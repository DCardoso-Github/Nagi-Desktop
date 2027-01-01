use super::{event, required, stamp};
use anyhow::{Result, ensure};
use fsrs::{FSRS, MemoryState};
use rusqlite::{Connection, params};
use serde_json::{Value, json};
const DAY: f64 = 86_400_000.;
fn options(conn: &Connection) -> Value {
    let raw=conn.query_row("SELECT value FROM settings WHERE key='review.schedule'",[],
        |r|r.get::<_,String>(0)).unwrap_or_default();
    serde_json::from_str(&raw).unwrap_or(Value::Null)
}
pub fn queue(conn: &Connection) -> Value {
    let mut scores = super::instant::queue(conn);
    if scores.is_object() {
        let config = options(conn);
        scores["retention"] = json!(config["retention"].as_i64().unwrap_or(90).clamp(75,98) as f64/100.);
        scores["cooldown"] = json!(config["cooldown"].as_i64().unwrap_or(30).clamp(1,1440));
    }
    scores
}
pub fn next(conn: &Connection, id: &str, now: i64) -> Result<Value> {
    choices(conn, id, now, false, &Value::Null)
}
pub fn preview(conn: &Connection, id: &str, now: i64, timing: &Value) -> Result<Value> {
    if !timing.is_object() { return next(conn, id, now); }
    choices(conn, id, now, false, timing)
}
fn choices(conn: &Connection, id: &str, now: i64, replaying:bool, timing: &Value) -> Result<Value> {
    let (last, s, d, f): (i64, Option<f32>, Option<f32>, Option<f32>) = conn.query_row(
        "SELECT last_review,stability,difficulty,fast FROM cards WHERE id=?",
        [id],
        |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)),
    )?;
    let memory = if let (Some(stability), Some(difficulty), Some(stability_fast)) = (s, d, f) {
        Some(MemoryState {
            stability,
            difficulty,
            // Android's single-trace FSRS does not have a fast state.
            stability_fast: if stability_fast>0. { stability_fast } else { stability },
        })
    } else {
        None
    };
    let elapsed = if memory.is_some() {
        (now - last).max(0) as f64 / DAY
    } else {
        0.
    };
    let config = options(conn);
    let read = |key: &str, min: i64, max: i64, fallback: i64| {
        timing[key].as_i64().filter(|n| (min..=max).contains(n))
            .or_else(|| config[key].as_i64()).unwrap_or(fallback).clamp(min,max)
    };
    let retention = read("retention", 75, 98, 90) as f32 / 100.;
    let maximum = read("maximum", 1, 36500, 36500);
    let retry = read("retry", 1, 1440, 1);
    let n = FSRS::default().next_states_with_elapsed_days(memory, retention, elapsed as f32)?;
    // Old histories must remain replayable after switching back to two buttons.
    let all = replaying || config["four"].as_bool().unwrap_or(false);
    let results = [(1, n.again), (2, n.hard), (3, n.good), (4, n.easy)]
        .into_iter()
        .filter(|(grade,_)| all || matches!(*grade,1|3))
        .map(|(grade, n)| {
            let m = n.memory;
            let delay = if grade == 1 {
                retry * 60_000
            } else {
                n.interval.round().clamp(1., maximum as f32) as i64 * DAY as i64
            };
            json!({
                "grade":grade,
                "delay":delay,
                "interval":n.interval,
                "stability":m.stability,
                "difficulty":m.difficulty,
                "fast":m.stability_fast
            })
        })
        .collect::<Vec<_>>();
    Ok(Value::Array(results))
}
pub fn grade(conn: &mut Connection, v: &Value) -> Result<Value> {
    let card = required(v, "card")?;
    let op = required(v, "id")?;
    let grade = v["grade"].as_i64().unwrap_or(0);
    ensure!(matches!(grade, 1..=4), "Nota inválida");
    let tx = conn.transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)?;
    if tx
        .prepare("SELECT 1 FROM reviews WHERE id=?")?
        .exists([op])?
    {
        return Ok(json!({"repeat":true}));
    }
    ensure!(!super::study_actions::cancelled(&tx,op)?,"Esta resposta já foi desfeita.");
    let answered: i64 = tx.query_row(
        "SELECT reps FROM cards WHERE id=? AND id NOT IN (SELECT card FROM card_trash)",
        [card],
        |r| r.get(0),
    )?;
    ensure!(
        v["reps"].as_i64() == Some(answered),
        "Este cartão foi atualizado. Reabra a revisão."
    );
    let now = stamp();
    let (deck,last,prev,prev_s,prev_d,prev_f):(String,i64,i64,Option<f32>,Option<f32>,Option<f32>)=tx.query_row(
        "SELECT deck,last_review,due,stability,difficulty,fast FROM cards WHERE id=?1 AND NOT EXISTS (SELECT 1 FROM settings WHERE key='suspended:'||?1) AND NOT EXISTS(SELECT 1 FROM card_study WHERE card=?1 AND deferred>?2)",params![card,now],|r|Ok((r.get(0)?,r.get(1)?,r.get(2)?,r.get(3)?,r.get(4)?,r.get(5)?))).map_err(|_|anyhow::anyhow!("Este cartão não está disponível."))?;
    ensure!(v["deck"].as_str().is_none_or(|d|d==deck)&&v["last"].as_i64().is_none_or(|t|t==last),"O cartão mudou. Atualize a sessão.");
    let model=FSRS::default();
    let prob=prev_s.zip(prev_d).filter(|(s,_)|*s>0.).map(|(s,d)|model.current_retrievability(super::study_actions::memory(s,d,prev_f.unwrap_or_default()),(now-last).max(0) as f32 / DAY as f32));
    let rwkv=if answered>0 {super::instant::forecast(&tx,card,now)}else{Value::Null};
    let target=v["timing"]["retention"].as_i64().or_else(||options(&tx)["retention"].as_i64()).unwrap_or(90).clamp(75,98);
    let previous_id:Option<String>=tx.query_row("SELECT (SELECT id FROM reviews WHERE card=? ORDER BY stamp DESC,id DESC LIMIT 1)",[card],|r|r.get(0))?;
    let after_rebuild=tx.prepare("SELECT 1 FROM review_context WHERE review=? AND json_extract(payload,'$.reconstructed')=1")?.exists([&previous_id])?;
    let cfg=options(&tx);
    let param=|k:&str,default:i64|v["timing"][k].as_i64().or_else(||cfg[k].as_i64()).unwrap_or(default);
    let meta=json!({"afterRebuild":after_rebuild,"previousId":previous_id,"policy":"windows-fsrs7-v1","maximum":param("maximum",36500),"retry":param("retry",1),"session":v["session"],"deck":deck,"at":now,"targetAt":now,"offset":chrono::Local::now().offset().local_minus_utc(),
        "previous":last,"previousDue":prev,"new":answered==0,"target":target,"fsrs":prob,"rwkv":rwkv,"model":"fsrs7","instant":"sm113-int8",
        "missing":if answered==0{"first"}else if rwkv.is_null(){"no-instant"}else{""}}).to_string();
    let choices = preview(&tx, card, now, &v["timing"])?;
    let n = choices.as_array().unwrap().iter().find(|n|n["grade"]==grade)
        .ok_or_else(||anyhow::anyhow!("Nota indisponível no modo de revisão atual."))?;
    let due = now + n["delay"].as_i64().unwrap();
    let ms = v["duration"].as_i64().unwrap_or(0).clamp(0, 600_000);
    let s = n["stability"].as_f64().unwrap();
    let d = n["difficulty"].as_f64().unwrap();
    let f = n["fast"].as_f64().unwrap();
    tx.execute(
        "INSERT INTO reviews VALUES(?,?,?,?,?,?,?,?,?,?)",
        params![
            op,
            card,
            now,
            grade,
            ms,
            n["interval"].as_f64(),
            due,
            s,
            d,
            f
        ],
    )?;
    tx.execute("INSERT INTO review_policies(review,policy) VALUES(?, 'windows-fsrs7-v1')",[op])?;
    tx.execute("INSERT INTO review_context(review,payload) VALUES(?,?)",params![op,meta])?;
    let skill = record_skill(&tx, v)?;
    tx.execute("UPDATE cards SET reps=reps+1, last_review=?,due=?,stability=?,difficulty=?,fast=? WHERE id=?",params![now,due,s,d,f,card])?;
    if let Some(example) = v["example"].as_str() {
        ensure!(
            tx.execute(
                "INSERT INTO review_examples SELECT ?1,id FROM examples WHERE id=?2 AND card=?3",
                params![op, example, card]
            )? == 1,
            "Exemplo inválido para a revisão"
        );
    }
    event(
        &tx,
        "review",
        op,
        &json!({"card":card,"grade":grade,"duration":ms,"stamp":now,"model":"fsrs7"}),
    )?;
    tx.commit()?;
    Ok(
        json!({"id":op,"card":card,"stamp":now,"grade":grade,"reviewMeta":meta,"s90":model.s90(super::study_actions::memory(s as f32,d as f32,f as f32)),"skill":skill,"duration":ms,"due":due,"stability":s,"difficulty":d,"fast":f,"interval":n["interval"],"example":v["example"]}),
    )
}
// A review is an immutable decision made on its originating device. The
// absolute due instant survives timezone, button and retention changes.
fn saved_state(r: &Value) -> Option<(i64,f64,f64,f64,f64)> {
    let at = r["stamp"].as_i64()?;
    let due = r["due"].as_i64()?;
    let s = r["stability"].as_f64()?;
    let d = r["difficulty"].as_f64()?;
    let f = r["fast"].as_f64().unwrap_or(0.);
    let interval = r["interval"].as_f64().unwrap_or((due as f64-at as f64)/DAY);
    if at<0 || due<=at || due-at>36500*86400000i64 || !(0.0..=1e7).contains(&s)
        || s==0. || !(1.0..=10.01).contains(&d) || !(0.0..=1e7).contains(&f)
        || !(0.0..=1e8).contains(&interval) { return None; }
    Some((due,s,d,f,interval))
}

// Optional context for a failed answer. Never manufacture another review to attach it.
pub fn record_skill<'a>(tx: &Connection, r: &'a Value) -> Result<Option<&'a str>> {
    if r["grade"] != 1 { return Ok(None); }
    let Some(skill @ ("reading" | "meaning" | "grammar" | "listening")) = r["skill"].as_str()
        else { return Ok(None); };
    tx.prepare_cached("INSERT OR IGNORE INTO review_skills(review,skill)
        SELECT id,? FROM reviews WHERE id=? AND card=? AND grade=1")?
        .execute(params![skill, required(r,"id")?,required(r,"card")?])?;
    Ok(Some(skill))
}

pub fn import_schedule(tx: &Connection, r: &Value) -> Result<()> {
    let Some((due,s,d,f,interval)) = saved_state(r) else { return Ok(()); };
    let id = required(r,"id")?;
    let policy = match r["policy"].as_str() {
        Some(v @ ("windows-fsrs7-v1" | "android-fsrs6-v1" | "legacy-v1")) => v,
        _ => "legacy-v1",
    };
    tx.prepare_cached("UPDATE reviews SET interval=?,due=?,stability=?,difficulty=?,fast=? WHERE id=?")?
        .execute(params![interval,due,s,d,f,id])?;
    tx.prepare_cached("INSERT OR IGNORE INTO review_policies(review,policy) VALUES(?,?)")?
        .execute(params![id,policy])?;
    Ok(())
}

pub fn replay(c: &Connection, card: &str) -> Result<()> {
    c.execute("UPDATE cards SET reps=0,last_review=0,stability=NULL,difficulty=NULL,fast=NULL,due=0 WHERE id=?",[card])?;
    let mut rebuild=false;
    let cancelled=super::rows(c,"SELECT review,original FROM review_void WHERE card=?",[card])?;
    let voids=cancelled.as_array().unwrap();
    let reviews = super::rows(
        c,
        "SELECT r.*,x.payload FROM reviews r LEFT JOIN review_context x ON x.review=r.id WHERE card=? ORDER BY stamp,id",
        [card],
    )?;
    for r in reviews.as_array().unwrap() {
        let at = r["stamp"].as_i64().unwrap();
        let grade = r["grade"].as_i64().unwrap();
        ensure!(
            matches!(grade, 1..=4),
            "O histórico contém notas de uma versão antiga. A importação foi cancelada."
        );
        // An offline descendant may have been graded using a cancelled answer.
        // Keep the grade and original decision, invalidate dependent predictions.
        let mut meta:Value=r["payload"].as_str().and_then(|p|serde_json::from_str(p).ok()).filter(Value::is_object).unwrap_or(json!({}));
        if meta["afterRebuild"]==true && meta["reconstructed"]!=true {
            let due:i64=c.query_row("SELECT due FROM cards WHERE id=?",[card],|r|r.get(0))?;
            if meta["previousDue"]==due {rebuild=false;}
        }
        rebuild |= !voids.is_empty() && (meta["reconstructed"]==true || voids.iter().any(|v|{
            if let Some(id)=meta["previousId"].as_str(){v["review"]==id}
            else if let Some(previous)=meta["previous"].as_i64(){previous>0 && v["original"]==previous}
            else{v["original"].as_i64().is_some_and(|t|t<=at)}
        }));
        if !rebuild {
            if let Some((due,s,d,f,_))=saved_state(r) {
                c.prepare_cached("UPDATE cards SET reps=reps+1,last_review=?,due=?,stability=?,difficulty=?,fast=? WHERE id=?")?
                    .execute(params![at,due,s,d,f,card])?;
                continue;
            }
        }
        let timing=if rebuild {
            let (last,due):(i64,i64)=c.query_row("SELECT last_review,due FROM cards WHERE id=?",[card],|r|Ok((r.get(0)?,r.get(1)?)))?;
            if meta["reconstructed"]!=true {
                meta["original"]=json!({"due":r["due"],"interval":r["interval"],"stability":r["stability"],"difficulty":r["difficulty"],"fast":r["fast"],"fsrs":meta["fsrs"],"rwkv":meta["rwkv"],"previous":meta["previous"],"previousDue":meta["previousDue"]});
            }
            meta["previous"]=json!(last);
            meta["previousDue"]=json!(due);
            meta["new"]=json!(last==0);
            meta["reconstructed"]=json!(true);
            meta["missing"]=json!("cancelled-predecessor");
            meta["fsrs"]=Value::Null;
            meta["rwkv"]=Value::Null;
            c.execute("INSERT OR REPLACE INTO review_context(review,payload) VALUES(?,?)",params![required(r,"id")?,meta.to_string()])?;
            json!({"retention":meta["target"].as_i64().unwrap_or(90).clamp(75,98),"maximum":meta["maximum"].as_i64().unwrap_or(36500).clamp(1,36500),"retry":meta["retry"].as_i64().unwrap_or(1).clamp(1,1440)})
        } else if meta["policy"]=="offline-fsrs7-v2" {
            json!({"retention":meta["target"],"maximum":meta["maximum"],"retry":meta["retry"]})
        } else {Value::Null};
        let n = &choices(c, card, at, true, &timing)?[(grade - 1) as usize];
        let due = at + n["delay"].as_i64().unwrap();
        let (s, d, f) = (
            n["stability"].as_f64(),
            n["difficulty"].as_f64(),
            n["fast"].as_f64(),
        );
        c.execute(
            "UPDATE reviews SET interval=?,due=?,stability=?,difficulty=?,fast=? WHERE id=?",
            params![n["interval"].as_f64(), due, s, d, f, required(r, "id")?],
        )?;
        c.execute("UPDATE cards SET reps=reps+1,last_review=?,due=?,stability=?,difficulty=?,fast=? WHERE id=?",params![at,due,s,d,f,card])?;
    }
    Ok(())
}
