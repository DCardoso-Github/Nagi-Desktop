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
    choices(conn, id, now, false)
}
fn choices(conn: &Connection, id: &str, now: i64, replaying:bool) -> Result<Value> {
    let (last, s, d, f): (i64, Option<f32>, Option<f32>, Option<f32>) = conn.query_row(
        "SELECT last_review,stability,difficulty,fast FROM cards WHERE id=?",
        [id],
        |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)),
    )?;
    let memory = if let (Some(stability), Some(difficulty), Some(stability_fast)) = (s, d, f) {
        Some(MemoryState {
            stability,
            difficulty,
            stability_fast,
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
    let retention = config["retention"].as_i64().unwrap_or(90).clamp(75,98) as f32 / 100.;
    let maximum = config["maximum"].as_i64().unwrap_or(36500).clamp(1,36500);
    let retry = config["retry"].as_i64().unwrap_or(1).clamp(1,1440);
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
    let choices = next(&tx, card, now)?;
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
        json!({"id":op,"card":card,"stamp":now,"grade":grade,"duration":ms,"due":due,"stability":s,"difficulty":d,"fast":f,"interval":n["interval"],"example":v["example"]}),
    )
}
pub fn replay(c: &Connection, card: &str) -> Result<()> {
    c.execute("UPDATE cards SET reps=0,last_review=0,stability=NULL,difficulty=NULL,fast=NULL,due=0 WHERE id=?",[card])?;
    let reviews = super::rows(
        c,
        "SELECT id,grade,stamp FROM reviews WHERE card=? ORDER BY stamp,id",
        [card],
    )?;
    for r in reviews.as_array().unwrap() {
        let at = r["stamp"].as_i64().unwrap();
        let grade = r["grade"].as_i64().unwrap();
        ensure!(
            matches!(grade, 1..=4),
            "O histórico contém notas de uma versão antiga. A importação foi cancelada."
        );
        let n = &choices(c, card, at, true)?[(grade - 1) as usize];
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
