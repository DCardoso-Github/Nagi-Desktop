//! Causal clocks are scoped to a collection. A later wall clock on another
//! computer is never sufficient reason to replace a local edit.
use super::*;
const CARDS: &str =
    "SELECT c.id,c.sense,c.term,c.reading,c.definition,c.source,c.created,c.deck,c.mastery,c.kind,
    coalesce(cs.override_level,'') overrideLevel,coalesce(cs.flag,'') flag,coalesce(cs.favorite,0) favorite,coalesce(cs.deferred,0) deferred,
    coalesce(t.labels,'') labels,coalesce(x.related,'') related,coalesce(x.memo,'') memo,
    (SELECT active FROM example_sort WHERE card=c.id) exampleOrder,
    coalesce(f.definition,'') rich,coalesce(f.memo,'') richMemo,
    EXISTS(SELECT 1 FROM settings WHERE key='suspended:'||c.id) suspended
    FROM cards c LEFT JOIN card_study cs ON cs.card=c.id LEFT JOIN tags t ON t.card=c.id LEFT JOIN card_extras x ON x.card=c.id
    LEFT JOIN card_format f ON f.card=c.id WHERE c.id NOT IN (SELECT card FROM card_trash)";
const EXAMPLES:&str="SELECT e.id,e.card,e.work,e.sentence,e.target,e.offset16,e.pos,e.created,
    a.translation,a.prompt,a.focus,a.start FROM examples e LEFT JOIN anki_context a ON a.example=e.id
    WHERE e.card NOT IN (SELECT card FROM card_trash)";
pub(super) fn init(db: &Connection) -> Result<()> {
    db.execute_batch("CREATE TABLE IF NOT EXISTS cloud_marks(vault TEXT,kind TEXT,id TEXT,digest TEXT NOT NULL,clock TEXT NOT NULL,PRIMARY KEY(vault,kind,id)) WITHOUT ROWID;")?;
    Ok(())
}
fn remember(tx: &Connection, cfg: &Config, kind: &str, id: &str, item: &Item) -> Result<()> {
    tx.prepare_cached("INSERT OR REPLACE INTO cloud_marks VALUES(?,?,?,?,?)")?
        .execute(params![
            cfg.vault,
            kind,
            id,
            hash(&serde_json::to_vec(&item.body)?),
            serde_json::to_string(&item.clock)?
        ])?;
    Ok(())
}
fn tick(clock: &mut Clock, device: &str) -> Result<()> {
    let n = clock.entry(device.into()).or_default();
    *n = n.checked_add(1).context("Versão inválida.")?;
    Ok(())
}
fn local(tx: &Connection, cfg: &Config, kind: &str, sql: &str) -> Result<BTreeMap<String, Item>> {
    let mut all = BTreeMap::new();
    let mut marks = tx
        .prepare_cached("SELECT digest,clock FROM cloud_marks WHERE vault=? AND kind=? AND id=?")?;
    for body in rows(tx, sql, [])?.as_array_mut().unwrap() {
        if kind=="card" && body["exampleOrder"].is_null() {
            if let Some(row)=body.as_object_mut(){row.remove("exampleOrder");}
        }
        let id = required(body, "id")?.to_owned();
        let (digest, version): (String, String) = marks
            .query_row(params![cfg.vault, kind, id], |r| Ok((r.get(0)?, r.get(1)?)))
            .optional()?
            .unwrap_or_else(|| ("".into(), "{}".into()));
        let mut item = Item {
            body: body.take(),
            clock: serde_json::from_str(&version)?,
        };
        if digest != hash(&serde_json::to_vec(&item.body)?) {
            tick(&mut item.clock, &cfg.device)?;
            remember(tx, cfg, kind, &id, &item)?;
        }
        all.insert(id, item);
    }
    Ok(all)
}
pub(super) fn snapshot(db: &mut Connection, cfg: &Config) -> Result<Manifest> {
    let tx = db.transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)?;
    let cards = local(&tx, cfg, "card", CARDS)?;
    let examples = local(&tx, cfg, "example", EXAMPLES)?;
    let works = rows(
        &tx,
        "SELECT id,title,kind FROM works WHERE id IN (SELECT work FROM examples WHERE card NOT IN (SELECT card FROM card_trash)) ORDER BY id",
        [],
    )?;
    let reviews = rows(
        &tx,
        "SELECT r.*,x.example,s.skill,(SELECT payload FROM review_context WHERE review=r.id) reviewMeta,coalesce(p.policy,'legacy-v1') policy FROM reviews r
         LEFT JOIN review_examples x ON x.review=r.id LEFT JOIN review_policies p ON p.review=r.id LEFT JOIN review_skills s ON s.review=r.id
         WHERE r.card NOT IN (SELECT card FROM card_trash) ORDER BY r.stamp,r.id",
        [],
    )?;
    let cancelled:Vec<Value>=serde_json::from_value(rows(&tx,"SELECT review,card,stamp,original FROM review_void ORDER BY review",[])?)?;
    tx.commit()?;
    Ok(Manifest {
        version: if cancelled.is_empty(){1}else{2},
        cancelled,
        vault: cfg.vault.clone(),
        device: cfg.device.clone(),
        cards,
        examples,
        works: serde_json::from_value(works)?,
        reviews: serde_json::from_value(reviews)?,
        ..Manifest::default()
    })
}
fn dominates(a: &Clock, b: &Clock) -> bool {
    b.iter().all(|(k, n)| a.get(k).copied().unwrap_or(0) >= *n)
}
fn preview(row: &Value, other: &Value) -> String {
    let label = if row["term"].is_string() {
        text(row, "term")
    } else {
        text(row, "sentence")
    };
    let mut summary = vec![label.chars().take(70).collect::<String>()];
    for (field, name) in [
        ("reading", "Leitura"),
        ("term", "Termo"),
        ("deck", "Baralho"),
        ("definition", "Definição"),
        ("labels", "Etiquetas"),
        ("source", "Dicionário"),
        ("suspended", "Suspenso"),
        ("overrideLevel", "JLPT manual"),
        ("flag", "Sinalizador"),
        ("favorite", "Favorito"),
        ("deferred", "Adiado até"),
        ("mastery", "Domínio"),
        ("kind", "Tipo"),
        ("sentence", "Frase"),
        ("target", "Destaque"),
        ("offset16", "Posição"),
        ("pos", "Origem"),
        ("work", "Obra"),
        ("translation", "Tradução"),
        ("prompt", "Pergunta"),
        ("focus", "Foco"),
        ("memo", "Nota"),
        ("related", "Expressões"),
    ] {
        let value = &row[field];
        if value == &other[field] {
            continue;
        }
        let printable = match value {
            Value::Null => "—".to_owned(),
            Value::String(s) if s.is_empty() => "—".to_owned(),
            Value::String(s) => s.chars().take(180).collect(),
            _ if field=="deferred" => value.as_i64().filter(|n|*n>0)
                .and_then(chrono::DateTime::from_timestamp_millis)
                .map(|t|t.with_timezone(&chrono::Local).format("%d/%m/%Y %H:%M").to_string())
                .unwrap_or_else(||"—".to_owned()),
            _ if field == "suspended" || field=="favorite" => {
                if value == 1 {
                    "Sim".to_owned()
                } else {
                    "Não".to_owned()
                }
            }
            _ => value.to_string(),
        };
        summary.push(format!("{name} · {printable}"));
    }
    if summary.len() == 1 {
        summary.push("Formatação ou metadados diferentes".into());
    }
    summary.join("\n").chars().take(520).collect()
}
fn merge_rows(
    tx: &Connection,
    cfg: &Config,
    peer: &Manifest,
    kind: &str,
    stats: &mut Stats,
    choice: &Value,
) -> Result<()> {
    let cards = kind == "card";
    let local = local(tx, cfg, kind, if cards { CARDS } else { EXAMPLES })?;
    let incoming = if cards { &peer.cards } else { &peer.examples };
    for (id, remote) in incoming {
        ensure!(
            id == required(&remote.body, "id")?
                && id.len() <= 256
                && !remote.clock.is_empty()
                && remote.clock.len() <= 512
                && remote
                    .clock
                    .iter()
                    .all(|(k, n)| Uuid::parse_str(k).is_ok() && *n > 0),
            "Identificador ou versão de cartão inválida."
        );
        let mut next = remote.clone();
        if let Some(here) = local.get(id) {
            if dominates(&here.clock, &remote.clock) {
                ensure!(
                    here.clock != remote.clock || here.body == remote.body,
                    "Versão inconsistente. Verifique se este perfil foi clonado."
                );
                continue;
            }
            if !dominates(&remote.clock, &here.clock) {
                for (k, v) in &here.clock {
                    let n = next.clock.entry(k.clone()).or_default();
                    *n = (*n).max(*v);
                }
                if here.body != remote.body {
                    let key = hash(&serde_json::to_vec(&(
                        &cfg.vault,
                        &peer.device,
                        kind,
                        id,
                        here,
                        remote,
                    ))?);
                    if choice["key"] != key || !matches!(text(choice, "use"), "local" | "remote") {
                        stats.conflict_count += 1;
                        if stats.conflicts.len() < 32 {
                            stats.conflicts.push(json!({"key":key,"kind":kind,"local":preview(&here.body,&remote.body),"remote":preview(&remote.body,&here.body)}));
                        }
                        continue;
                    }
                    if choice["use"] == "local" {
                        next.body = here.body.clone();
                    }
                    tick(&mut next.clock, &cfg.device)?;
                }
            }
            if next.body == here.body {
                remember(tx, cfg, kind, id, &next)?;
                continue;
            }
            stats.updated += 1;
        } else {
            // A locally removed item cannot be resurrected by an older snapshot.
            if tx
                .prepare_cached("SELECT 1 FROM cloud_marks WHERE vault=? AND kind=? AND id=?")?
                .exists(params![cfg.vault, kind, id])?
                || tx
                    .prepare_cached("SELECT 1 FROM card_trash WHERE card=?")?
                    .exists([if cards {
                        id.as_str()
                    } else {
                        text(&remote.body, "card")
                    }])?
            {
                continue;
            }
            if cards {
                stats.cards += 1;
            } else {
                if !tx
                    .prepare_cached("SELECT 1 FROM cards WHERE id=?")?
                    .exists([text(&remote.body, "card")])?
                {
                    continue;
                }
                stats.examples += 1;
            }
        }
        if cards {
            save_card(tx, &next.body)?
        } else {
            save_example(tx, &next.body)?
        }
        remember(tx, cfg, kind, id, &next)?;
    }
    Ok(())
}
fn save_card(tx: &Connection, v: &Value) -> Result<()> {
    let id = required(v, "id")?;
    learning::validate_deck(required(v, "deck")?)?;
    tx.prepare_cached("INSERT INTO cards(id,sense,term,reading,definition,source,created,word_audio,word_synth,deck,mastery,kind)
       VALUES(?,?,?,?,?,?,?,'',0,?,?,?) ON CONFLICT(id) DO UPDATE SET sense=excluded.sense,term=excluded.term,
       reading=excluded.reading,definition=excluded.definition,source=excluded.source,deck=excluded.deck,mastery=excluded.mastery,kind=excluded.kind")?
      .execute(params![id,required(v,"sense")?,required(v,"term")?,text(v,"reading"),text(v,"definition"),text(v,"source"),v["created"].as_i64(),text(v,"deck"),text(v,"mastery"),text(v,"kind")])
      .context("Não foi possível combinar os cartões. Confira se há duas cópias da mesma acepção.")?;
    tx.prepare_cached("INSERT OR REPLACE INTO tags(card,labels) VALUES(?,?)")?
        .execute(params![id, text(v, "labels")])?;
    tx.prepare_cached("INSERT OR REPLACE INTO card_extras(card,related,memo) VALUES(?,?,?)")?
        .execute(params![id, text(v, "related"), text(v, "memo")])?;
    tx.prepare_cached("INSERT OR REPLACE INTO card_format(card,definition,memo) VALUES(?,?,?)")?
        .execute(params![id, text(v, "rich"), text(v, "richMemo")])?;
    if let Some(order)=v["exampleOrder"].as_str(){crate::card_care::order(tx,id,order,false)?;}
    if v["overrideLevel"].is_string(){crate::study_actions::meta(tx,id,v)?;}
    let key = format!("suspended:{id}");
    if v["suspended"] == 1 {
        tx.prepare_cached("INSERT OR REPLACE INTO settings VALUES(?,'1')")?
            .execute([key])?;
    } else {
        tx.prepare_cached("DELETE FROM settings WHERE key=?")?
            .execute([key])?;
    }
    Ok(())
}
fn save_example(tx: &Connection, v: &Value) -> Result<()> {
    let id = required(v, "id")?;
    tx.prepare_cached("INSERT INTO examples(id,card,work,sentence,target,offset16,pos,image,voice,synth,created)
       VALUES(?,?,?,?,?,?,?,'','',0,?) ON CONFLICT(id) DO UPDATE SET sentence=excluded.sentence,target=excluded.target,
       offset16=excluded.offset16,pos=excluded.pos,work=excluded.work,card=excluded.card")?
        .execute(params![id,required(v,"card")?,required(v,"work")?,text(v,"sentence"),text(v,"target"),v["offset16"].as_i64(),v["pos"].as_f64(),v["created"].as_i64()])?;
    tx.prepare_cached("INSERT OR REPLACE INTO anki_context(example,translation,prompt,focus,start) VALUES(?,?,?,?,?)")?
        .execute(params![id,v["translation"].as_str(),v["prompt"].as_str(),v["focus"].as_str(),v["start"].as_i64()])?;
    Ok(())
}
pub(super) fn merge(
    db: &mut Connection,
    cfg: &Config,
    remote: &Manifest,
    stats: &mut Stats,
    choice: &Value,
) -> Result<()> {
    let tx = db.transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)?;
    for w in &remote.works {
        tx.prepare_cached(
            "INSERT INTO works(id,title,kind,changed) VALUES(?,?,?,0) ON CONFLICT(id) DO NOTHING",
        )?
        .execute(params![
            required(w, "id")?,
            text(w, "title"),
            text(w, "kind")
        ])?;
    }
    merge_rows(&tx, cfg, remote, "card", stats, choice)?;
    merge_rows(&tx, cfg, remote, "example", stats, choice)?;
    let mut replay = BTreeSet::new();
    ensure!(remote.cancelled.is_empty() || remote.version==2,"Atualize o cliente de sincronização.");
    for v in &remote.cancelled {
        let card=required(v,"card")?;
        if crate::study_actions::cancel(&tx,v)? {
            replay.insert(card);
            if tx.prepare_cached("SELECT 1 FROM reviews WHERE card=? AND stamp>?")?.exists(params![card,v["original"].as_i64()])? {
                stats.warnings.insert("A correção encontrou uma resposta posterior. Confira o histórico do cartão.".to_owned());
            }
        }
    }
    for r in &remote.reviews {
        let id = required(r, "id")?;
        let card = required(r, "card")?;
        if crate::study_actions::cancelled(&tx,id)? {continue;}
        let at = r["stamp"].as_i64().context("Data inválida.")?;
        ensure!(
            (0..=stamp() + 86400000).contains(&at),
            "Data da revisão inválida."
        );
        let n=tx.prepare_cached("INSERT OR IGNORE INTO reviews(id,card,stamp,grade,duration,interval,due,stability,difficulty,fast)
            SELECT ?,?,?,?,?,0,0,0,0,0 WHERE EXISTS(SELECT 1 FROM cards WHERE id=? AND id NOT IN (SELECT card FROM card_trash))")?
            .execute(params![id,card,at,r["grade"].as_i64().filter(|x|(1..=4).contains(x)).context("Resposta inválida.")?,r["duration"].as_i64().unwrap_or(0),card])?;
        if n > 0 {
            review::import_schedule(&tx,r)?;
            replay.insert(card);
            stats.reviews += 1;
        }
        if let Some(meta)=r["reviewMeta"].as_str().filter(|m|m.len()<8192) {
            tx.execute("INSERT OR IGNORE INTO review_context SELECT id,? FROM reviews WHERE id=? AND card=?",params![meta,id,card])?;
        }
        review::record_skill(&tx,r)?;
        // A linked example may arrive in a later synchronization.
        if let Some(e) = r["example"].as_str() {
            tx.prepare_cached("INSERT OR IGNORE INTO review_examples
                SELECT r.id,e.id FROM reviews r JOIN examples e ON e.card=r.card
                WHERE r.id=? AND e.id=? AND r.card=?")?.execute(params![id,e,card])?;
        }
    }
    for card in replay {
        review::replay(&tx, card)?;
        if tx.prepare_cached("SELECT 1 FROM review_context x JOIN reviews r ON r.id=x.review WHERE r.card=? AND json_extract(x.payload,'$.reconstructed')=1")?.exists([card])? {
            stats.warnings.insert("Uma resposta offline dependia de uma nota desfeita. Mantivemos a resposta e recalculamos a agenda. Confira o histórico.".to_owned());
        }
    }
    tx.commit()?;
    Ok(())
}
