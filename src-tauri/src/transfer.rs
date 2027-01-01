use super::*;
use base64::{Engine, engine::general_purpose::STANDARD};
use std::{fs, io::Write};

const LIMIT: usize = 128 * 1024 * 1024;
fn media_url(root: &Path, path: &str, budget: &mut usize) -> Result<String> {
    if path.is_empty() {
        return Ok(String::new());
    }
    let f = Path::new(path);
    card_media::relative(root,f)?;
    let mime = match f.extension().and_then(|x| x.to_str()) {
        Some("jpg") => "image/jpeg",
        Some("png") => "image/png",
        Some("gif") => "image/gif",
        Some("webp") => "image/webp",
        Some("avif") => "image/avif",
        Some("svg") => "image/svg+xml",
        Some("webm") => "audio/webm",
        Some("mp3") => "audio/mpeg",
        Some("ogg"|"opus") => "audio/ogg",
        Some("m4a") => "audio/mp4",
        Some("aac") => "audio/aac",
        Some("flac") => "audio/flac",
        Some("wav") => "audio/wav",
        _ => bail!("Mídia incompatível"),
    };
    let size = fs::metadata(f)?.len() as usize;
    ensure!(
        size <= *budget,
        "Selecione menos cartões ou desative os anexos."
    );
    *budget -= size;
    Ok(format!(
        "data:{mime};base64,{}",
        STANDARD.encode(fs::read(f)?)
    ))
}
pub fn export(root: &Path, c: &mut Connection, p: &Value) -> Result<Value> {
    let ids = p["cards"].as_array().context("Escolha um baralho")?;
    ensure!(
        (1..=200).contains(&ids.len()),
        "Escolha entre 1 e 200 cartões"
    );
    let out = Path::new(required(p, "path")?);
    ensure!(
        out.is_absolute()
            && out
                .extension()
                .is_some_and(|x| x.eq_ignore_ascii_case("html")),
        "Use a extensão .html"
    );
    let tx = c.transaction()?;
    let id = uuid::Uuid::new_v4().to_string();
    let now = stamp();
    let mut cards = Vec::new();
    let mut budget = LIMIT;
    let attach = p["media"] == true;
    let mut deck=None;
    let mut instant:Option<Value>=None;
    let timing=&p["timing"];
    let goal=timing["retention"].as_i64().filter(|v|(75..=98).contains(v));
    for item in ids {
        let cid = item.as_str().context("Cartão inválido")?;
        let mut card=rows(&tx,"SELECT id,deck,last_review,due,reps,(SELECT id FROM reviews WHERE card=cards.id ORDER BY stamp DESC,id DESC LIMIT 1) previousId,kind,term,reading,definition,CASE WHEN word_synth THEN '' ELSE word_audio END AS word_audio,0 AS synthetic FROM cards WHERE id=?1 AND id NOT IN (SELECT card FROM card_trash) AND NOT EXISTS(SELECT 1 FROM card_study WHERE card=?1 AND deferred>?2) AND NOT EXISTS(SELECT 1 FROM settings WHERE key='suspended:'||?1)",params![cid,now])?[0].take();
        ensure!(
            !card.is_null(),
            "A fila mudou. Selecione os cartões novamente."
        );
        let name=required(&card,"deck")?.to_owned();
        ensure!(p["deck"].as_str().is_none_or(|d|d==name) && deck.get_or_insert(name.clone())==&name,"Escolha apenas um baralho.");
        let last=card["last_review"].as_i64().unwrap_or(0);
        ensure!(p["last"].is_null() || p["last"][cid].as_i64()==Some(last),"O cartão já foi alterado. Atualize a fila.");
        let due=card["due"].as_i64().unwrap_or(0);
        let fresh=card["reps"]==0;
        let available=if fresh {due<=now} else {
            let queue=instant.get_or_insert_with(||review::queue(&tx));
            let goal=goal.map(|v|v as f64/100.).or_else(||queue["retention"].as_f64()).unwrap_or(0.9);
            match queue["scores"][cid].as_f64(){
                Some(score)=>score<=goal && now-last>=queue["cooldown"].as_i64().unwrap_or(30)*60000,
                None=>due<=now,
            }
        };
        ensure!(available,"A fila mudou. Atualize a seleção.");
        let metadata=json!({"session":id,"deck":name,"new":fresh,"previous":last,"previousDue":due,"previousId":card["previousId"],
            "target":goal,"retry":timing["retry"],"maximum":timing["maximum"],"model":"fsrs7","policy":"offline-fsrs7-v2","missing":"offline"});
        if let Some(object)=card.as_object_mut(){
            for k in ["last_review","due","previousId","reps","deck"]{object.remove(k);}
        }
        let mut examples = rows(
            &tx,
            "SELECT e.id AS id,sentence,target,offset16,title,CASE WHEN synth THEN '' ELSE voice END AS voice,0 AS synth,image,e.work,a.translation,a.prompt,a.focus,a.start FROM examples e JOIN works w ON e.work=w.id LEFT JOIN anki_context a ON a.example=e.id WHERE e.card=? ORDER BY e.created,e.rowid",
            [cid],
        )?;
        ensure!(!examples[0].is_null(), "Cartão sem exemplo");
        let audio = card["word_audio"].take();
        if attach {
            card["word"] = json!(media_url(root, audio.as_str().unwrap_or(""), &mut budget)?);
        }
        for e in examples.as_array_mut().unwrap() {
            let image = e["image"].take();
            let voice = e["voice"].take();
            if attach {
                e["image"] = if image == "" {
                    Value::Null
                } else {
                    json!(media_url(root, image.as_str().unwrap_or(""), &mut budget)?)
                };
                e["voice"] = json!(media_url(root, voice.as_str().unwrap_or(""), &mut budget)?);
            }
        }
        card["examples"] = examples;
        cards.push(card);
        tx.execute(
            "INSERT INTO offline_pack VALUES (?,?,?)",
            params![id, cid, now],
        )?;
        tx.execute("INSERT INTO offline_context(batch,card,payload) VALUES(?,?,?)",params![id,cid,metadata.to_string()])?;
    }
    let body = json!({"id":id,"cards":cards})
        .to_string()
        .replace('<', "\\u003c")
        .replace('>', "\\u003e")
        .replace('&', "\\u0026");
    let html = include_str!("mobile.html").replacen("__NAGI_DATA__", &body, 1);
    let mut dest = fs::File::create_new(out).context("Escolha outro nome para a sessão")?;
    dest.write_all(html.as_bytes())?;
    dest.sync_all()?;
    tx.commit()?;
    Ok(json!({"id":id,"count":cards.len()}))
}
pub fn import(c: &mut Connection, p: &Value) -> Result<Value> {
    let path = media::verify_file(required(p, "path")?, &["json"])?;
    ensure!(
        fs::metadata(&path)?.len() < 1_000_000,
        "Arquivo grande demais."
    );
    let contents: Value = serde_json::from_slice(&fs::read(path)?)?;
    if p["newCards"] == true {
        return mobile_cards::receive(c, &contents);
    }
    ensure!(contents["kind"].is_null(), "Use a opção Importar cartões do celular para este arquivo.");
    merge(c, &contents)
}
mod mobile_cards;
pub fn merge(c: &mut Connection, v: &Value) -> Result<Value> {
    let batch = required(v, "id")?;
    let votes = v["votes"].as_array().context("Arquivo sem respostas")?;
    let cancellations=v["cancelled"].as_array().map(Vec::as_slice).unwrap_or(&[]);
    ensure!(
        (v["version"]==2 || (v["version"]==1 && cancellations.is_empty())) && (!votes.is_empty() || !cancellations.is_empty()) && votes.len()<=200 && cancellations.len()<=1000,
        "Formato de sessão inválido."
    );
    let tx = c.transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)?;
    let mut removed=0;
    let mut revisions=std::collections::HashMap::new();
    for item in cancellations {
        let cid=required(item,"card")?;
        let revision=revisions.entry(cid).or_insert(0u64);
        ensure!(item["revision"].as_u64()==Some(*revision),"Sequência de correções incompleta.");
        let original=item["original"].as_i64().context("Falta o horário da resposta.")?;
        let at=item["stamp"].as_i64().context("Falta o horário da correção.")?;
        ensure!(original<=at && at<=stamp()+300000 && tx.prepare_cached("SELECT 1 FROM offline_pack WHERE id=? AND card=? AND stamp<=?")?.exists(params![batch,cid,original])?,"Correção fora da sessão.");
        let op=offline_id(batch,cid,*revision);
        let void=json!({"review":op,"card":cid,"stamp":at,"original":original});
        let was_applied=tx.prepare_cached("SELECT 1 FROM reviews WHERE id=?")?.exists([&op])?;
        if crate::study_actions::cancel(&tx,&void)? {review::replay(&tx,cid)?;}
        if was_applied {removed+=1;}
        *revision+=1;
    }
    let mut seen=std::collections::HashSet::new();
    for vote in votes{
        let cid=required(vote,"card")?;
        ensure!(seen.insert(cid)&&vote["revision"].as_u64().unwrap_or(0)==revisions.get(cid).copied().unwrap_or(0),"Versão de resposta incorreta.");
    }
    let mut result = consume_votes(&tx, batch, votes)?;
    result["removed"]=json!(removed);
    tx.commit()?;
    Ok(result)
}
fn offline_id(batch:&str,cid:&str,revision:u64)->String{
    if revision==0{format!("offline:{batch}:{cid}")}else{format!("offline-v2:{batch}:{revision}:{cid}")}
}
fn consume_votes(tx: &Connection, batch: &str, votes: &[Value]) -> Result<Value> {
    let mut applied = 0;
    for vote in votes {
        let cid = required(vote, "card")?;
        let issued: i64 = tx
            .query_row(
                "SELECT stamp FROM offline_pack WHERE id=? AND card=? AND card NOT IN (SELECT card FROM card_trash)",
                params![batch, cid],
                |r| r.get(0),
            )
            .context("Sessão ou cartão ausente nesta coleção.")?;
        let stamp_vote = vote["stamp"].as_i64().context("Data inválida")?;
        let grade = vote["grade"].as_i64().unwrap_or(0);
        ensure!(
            (issued..=stamp() + 300000).contains(&stamp_vote) && (1..=4).contains(&grade),
            "Confira o horário do aparelho e as respostas."
        );
        let op=offline_id(batch,cid,vote["revision"].as_u64().unwrap_or(0));
        if crate::study_actions::cancelled(&tx,&op)? {continue;}
        let existing = rows(
            &tx,
            "SELECT grade,stamp,(SELECT example FROM review_examples WHERE review=reviews.id) example FROM reviews WHERE id=?",
            [&op],
        )?;
        if !existing[0].is_null() {
            ensure!(
                existing[0]["grade"] == grade
                    && existing[0]["stamp"] == stamp_vote
                    && existing[0]["example"] == vote["example"],
                "Duas respostas diferentes para o mesmo pacote. Preserve os dois arquivos e confira a sessão."
            );
            continue;
        }
        let elapsed = vote["duration"].as_i64().unwrap_or(0).clamp(0, 600000);
        tx.execute(
            "INSERT INTO reviews VALUES(?,?,?,?,?,0,0,0,0,0)",
            params![op, cid, stamp_vote, grade, elapsed],
        )?;
        if let Some(ex) = vote["example"].as_str() {
            ensure!(tx.execute("INSERT INTO review_examples SELECT ?1,id FROM examples WHERE card=?2 AND id=?3",params![op,cid,ex])?==1,"O exemplo de revisão não pertence ao cartão.");
        }
        let saved:Option<String>=tx.query_row("SELECT (SELECT payload FROM offline_context WHERE batch=? AND card=?)",params![batch,cid],|r|r.get(0))?;
        if let Some(raw)=saved{
            let mut meta:Value=serde_json::from_str(&raw)?;
            meta["at"]=json!(stamp_vote);
            meta["offset"]=json!(vote["offset"].as_i64().filter(|o|o.abs_diff(0)<=86400).unwrap_or_else(||chrono::Local::now().offset().local_minus_utc() as i64));
            tx.execute("INSERT INTO review_context(review,payload) VALUES(?,?)",params![op,meta.to_string()])?;
            tx.execute("INSERT INTO review_policies(review,policy) VALUES(?,'windows-fsrs7-v1')",[&op])?;
        }
        // A synchronized review can fall before an existing local answer.
        // Preserve existing decisions and schedule only incomplete votes.
        review::replay(tx, cid)?;
        event(
            tx,
            "review",
            &op,
            &json!({"card":cid,"grade":grade,"stamp":stamp_vote,"duration":elapsed,"model":"fsrs7"}),
        )?;
        applied += 1;
    }
    Ok(json!({"applied":applied,"repeated":votes.len()-applied}))
}
