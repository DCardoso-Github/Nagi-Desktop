use super::*;
pub fn remember(c: &Connection, id: &str, p: &Value) -> Result<()> {
    let work = required(p, "work")?;
    if !p["cue"].is_object() {
        return Ok(());
    }
    let mut origin = p["cue"].clone();
    // A hand-picked range must never be replaced with a single line during
    // automatic subtitle reconciliation. The full selection is in its receipt.
    if let Some(lines) = p["clip"]["lines"].as_array() {
        if lines.len()>1 || p["clip"]["delay"].as_f64()!=Some(0.)
            || p["clip"]["lead"].as_f64()!=Some(0.12) || p["clip"]["tail"].as_f64()!=Some(0.16)
            || p["clip"]["frame"].is_number() {
            origin["fixedRange"] = json!(true);
        }
    }
    c.execute(
        "INSERT INTO example_source SELECT ?,id,?,?,?,?,? FROM files WHERE work=?",
        params![
            id,
            p["audio"].as_i64().unwrap_or(0),
            origin.to_string(),
            !text(p, "imageFile").is_empty() || !text(p, "image").is_empty(),
            !text(p, "phraseFile").is_empty(),
            text(p, "sentence") != text(&p["cue"], "body"),
            work
        ],
    )?;
    Ok(())
}
fn current(c: &Connection, work: &str) -> Result<Value> {
    rows(
        c,
        "SELECT e.*,s.track,s.origin,s.lock_image,s.lock_voice,s.lock_text,s.file,f.id actual,f.signature,w.kind,w.path,j.revision FROM examples e JOIN example_source s ON s.example=e.id JOIN files f ON f.work=e.work JOIN works w ON w.id=e.work JOIN jobs j ON j.work=w.id WHERE e.work=?",
        [work],
    )
}
fn prepare(root: &Path, c: &mut Connection, x: &Value, cue: &Value) -> Result<()> {
    ensure!(x["actual"] == x["file"], "Arquivo de origem substituído");
    let start = cue["s"].as_f64().context("Tempo inicial ausente")?;
    let end = cue["e"].as_f64().context("Tempo final ausente")?;
    let path = Path::new(required(x, "path")?);
    ensure!(
        library::signature(path)? == text(x, "signature"),
        "Aguarde a verificação do arquivo"
    );
    let old: Value = serde_json::from_str(required(x, "origin")?)?;
    let moved = old["s"] != cue["s"] || old["e"] != cue["e"];
    let id = required(x, "id")?;
    let target = required(x, "target")?;
    let body = if x["lock_text"] == 1 {
        text(x, "sentence")
    } else {
        required(cue, "body")?
    };
    let off = if body == text(x, "sentence") {
        x["offset16"].as_i64().context("Destaque inválido")?
    } else {
        ensure!(body.matches(target).count() == 1, "Destaque ambíguo");
        body.split_once(target)
            .context("Alvo ausente")?
            .0
            .encode_utf16()
            .count() as i64
    };
    let voice = if x["lock_voice"] == 0 && (moved || x["synth"] == 1) {
        media::clip(
            root,
            path,
            start,
            end,
            false,
            x["track"].as_u64().unwrap_or(0),
        )?
    } else {
        text(x, "voice").to_owned()
    };
    let image =
        if x["kind"] == "Vídeo" && x["lock_image"] == 0 && (moved || text(x, "image").is_empty()) {
            media::clip(root, path, start, end, true, 0)?
        } else {
            text(x, "image").to_owned()
        };
    let tx = c.transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)?;
    ensure!(
        library::signature(path)? == text(x, "signature"),
        "A mídia mudou."
    );
    let fresh = current(&tx, required(x, "work")?)?;
    ensure!(
        fresh.as_array().unwrap().contains(x),
        "O exemplo foi editado. Tente novamente."
    );
    tx.execute(
        "UPDATE examples SET sentence=?,offset16=?,pos=?,image=?,voice=?,synth=? WHERE id=?",
        params![
            body,
            off,
            start,
            image,
            voice,
            voice == text(x, "voice") && x["synth"] == 1,
            id
        ],
    )?;
    tx.execute(
        "UPDATE example_source SET origin=? WHERE example=?",
        params![cue.to_string(), id],
    )?;
    tx.execute("DELETE FROM proposals WHERE example=?", [id])?;
    event(
        &tx,
        "exampleUpdated",
        id,
        &json!({"work":x["work"],"sentence":body,"pos":start,"offset16":off}),
    )?;
    card_media::finish(tx,Some(&[required(x,"card")?.to_owned()]))?;
    Ok(())
}
fn neighbor(cues: &[Value], i: usize) -> Value {
    let mut v = cues[i].clone();
    v["before"] = json!(
        i.checked_sub(1)
            .map(|a| text(&cues[a], "body"))
            .unwrap_or("")
    );
    v["after"] = json!(cues.get(i + 1).map(|a| text(a, "body")).unwrap_or(""));
    v
}
pub fn reconcile(root: &Path, c: &mut Connection, p: &Value) -> Result<Value> {
    let work = required(p, "work")?;
    let cues = p["cues"].as_array().context("Sem falas")?;
    let mut updated = 0;
    let mut pending = 0;
    for x in current(c, work)?.as_array().unwrap() {
        if p["revision"] != x["revision"] {
            break;
        }
        let key = text(x, "id");
        let old: Value = serde_json::from_str(text(x, "origin"))?;
        if old["fixedRange"] == true { continue; }
        let start = old["s"].as_f64().unwrap_or(-1.);
        let target = text(x, "target");
        let candidates = cues
            .iter()
            .enumerate()
            .filter(|(_, v)| {
                let diff = (v["s"].as_f64().unwrap_or(-10.) - start).abs();
                diff <= 6. && text(v, "body").contains(target)
            })
            .map(|(i, _)| neighbor(cues, i))
            .collect::<Vec<_>>();
        if candidates
            .iter()
            .any(|v| v["body"] == old["body"] && v["s"] == old["s"] && v["e"] == old["e"])
        {
            c.execute("DELETE FROM proposals WHERE example=?", [key])?;
            continue;
        }
        let mut reason = "Confira qual fala corresponde ao exemplo.".to_owned();
        if let [v] = candidates.as_slice() {
            let context = ["before", "after"]
                .iter()
                .any(|k| !text(&old, k).is_empty() && text(&old, k) == text(v, k));
            let close = (v["s"].as_f64().unwrap_or(-10.) - start).abs() < 1.5;
            let normalize = |s: &str| {
                s.chars()
                    .filter(|c| !c.is_whitespace() && !"。！？、…「」『』!?".contains(*c))
                    .collect::<String>()
            };
            let same = normalize(text(v, "body")) == normalize(text(&old, "body"));
            if close && context && same && x["file"] == x["actual"] {
                match prepare(root, c, x, v) {
                    Ok(()) => {
                        updated += 1;
                        continue;
                    }
                    Err(e) => reason = format!("Recorte preservado. {e}"),
                }
            }
        } else if candidates.is_empty() {
            reason =
                "O termo não aparece perto do tempo original. O exemplo foi preservado.".to_string()
        }
        c.execute(
            "INSERT OR REPLACE INTO proposals VALUES(?,?,?)",
            params![key, json!(candidates).to_string(), reason],
        )?;
        pending += 1;
    }
    Ok(json!({"updated":updated,"pending":pending}))
}
pub fn resolve(root: &Path, c: &mut Connection, p: &Value) -> Result<Value> {
    let id = required(p, "example")?;
    let (work,data):(String,String)=c.query_row("SELECT e.work,p.candidates FROM proposals p JOIN examples e ON p.example=e.id WHERE e.id=?",[id],|r|Ok((r.get(0)?,r.get(1)?)))?;
    ensure!(
        data == text(p, "candidates"),
        "A proposta mudou. Confira novamente."
    );
    if let Some(n) = p["index"].as_u64() {
        let cues: Value = serde_json::from_str(&data)?;
        let values = current(c, &work)?;
        let x = values
            .as_array()
            .unwrap()
            .iter()
            .find(|x| x["id"] == id)
            .context("Exemplo ausente")?;
        prepare(root, c, x, &cues[n as usize])?;
    } else {
        let tx = c.transaction()?;
        tx.execute("DELETE FROM proposals WHERE example=?", [id])?;
        tx.execute("DELETE FROM example_source WHERE example=?", [id])?;
        tx.commit()?;
    }
    Ok(json!(true))
}
