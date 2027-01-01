use super::*;
use fsrs::{FSRS, MemoryState};
use rusqlite::{OptionalExtension, TransactionBehavior};

pub fn init(c: &Connection) -> Result<()> {
    let tx = c.unchecked_transaction()?;
    tx.execute_batch("CREATE TABLE IF NOT EXISTS card_study(
        card TEXT PRIMARY KEY REFERENCES cards(id) ON DELETE CASCADE,
        override_level TEXT NOT NULL DEFAULT '', flag TEXT NOT NULL DEFAULT '',
        favorite INTEGER NOT NULL DEFAULT 0, deferred INTEGER NOT NULL DEFAULT 0);
        CREATE TABLE IF NOT EXISTS offline_context(
        batch TEXT NOT NULL,card TEXT NOT NULL,payload TEXT NOT NULL CHECK(json_valid(payload)),
        PRIMARY KEY(batch,card),FOREIGN KEY(batch,card) REFERENCES offline_pack(id,card) ON DELETE CASCADE);
        CREATE TABLE IF NOT EXISTS review_context(
        review TEXT PRIMARY KEY REFERENCES reviews(id) ON DELETE CASCADE,
        payload TEXT NOT NULL CHECK(json_valid(payload)));
        CREATE TABLE IF NOT EXISTS review_void(
        review TEXT PRIMARY KEY,card TEXT NOT NULL, stamp INTEGER NOT NULL, original INTEGER NOT NULL);
        CREATE INDEX IF NOT EXISTS review_void_card ON review_void(card);
        CREATE TABLE IF NOT EXISTS study_undo(id TEXT PRIMARY KEY, payload TEXT NOT NULL);")?;
    tx.commit()?;
    Ok(())
}

pub fn meta(c: &Connection, card: &str, p: &Value) -> Result<()> {
    c.execute("INSERT OR IGNORE INTO card_study(card) VALUES(?)", [card])?;
    let level = p["overrideLevel"].as_str();
    let flag = p["flag"].as_str();
    ensure!(
        matches!(level, None | Some("" | "N1" | "N2" | "N3" | "N4" | "N5")),
        "Nível inválido."
    );
    ensure!(
        matches!(
            flag,
            None | Some("" | "red" | "blue" | "green" | "yellow" | "purple")
        ),
        "Sinalizador inválido."
    );
    let fav = p["favorite"]
        .as_bool()
        .map(i64::from)
        .or(p["favorite"].as_i64());
    c.execute("UPDATE card_study SET override_level=coalesce(?,override_level),flag=coalesce(?,flag),favorite=coalesce(?,favorite),deferred=coalesce(?,deferred) WHERE card=?",
        params![level,flag,fav,p["deferred"].as_i64(),card])?;
    Ok(())
}

fn fields(c: &Connection, id: &str) -> Result<Value> {
    let v=rows(c,"SELECT c.id,c.term,c.reading,c.definition,coalesce(x.memo,'') memo,coalesce(f.definition,'') rich,coalesce(f.memo,'') richMemo,
        coalesce(s.override_level,'') overrideLevel,coalesce(s.flag,'') flag,coalesce(s.favorite,0) favorite,coalesce(s.deferred,0) deferred
        FROM cards c LEFT JOIN card_study s ON s.card=c.id LEFT JOIN card_extras x ON x.card=c.id
        LEFT JOIN card_format f ON f.card=c.id WHERE c.id=? AND c.id NOT IN (SELECT card FROM card_trash)", [id])?;
    ensure!(v[0].is_object(), "Cartão indisponível.");
    Ok(v[0].clone())
}
fn save(c: &Connection, id: &str, v: &Value) -> Result<()> {
    meta(c, id, v)?;
    c.execute(
        "UPDATE cards SET term=?,reading=?,definition=? WHERE id=?",
        params![
            text(v, "term"),
            text(v, "reading"),
            text(v, "definition"),
            id
        ],
    )?;
    c.execute("INSERT INTO card_extras(card,related,memo) VALUES(?,'',?) ON CONFLICT(card) DO UPDATE SET memo=excluded.memo",params![id,text(v,"memo")])?;
    c.execute(
        "INSERT OR REPLACE INTO card_format(card,definition,memo) VALUES(?,?,?)",
        params![id, text(v, "rich"), text(v, "richMemo")],
    )?;
    Ok(())
}
pub fn change(c: &mut Connection, p: &Value) -> Result<Value> {
    let tx = c.transaction_with_behavior(TransactionBehavior::Immediate)?;
    if let Some(key) = p["undo"].as_str() {
        let raw: String =
            tx.query_row("SELECT payload FROM study_undo WHERE id=?", [key], |r| {
                r.get(0)
            })?;
        let batch: Vec<Value> = serde_json::from_str(&raw)?;
        for pair in batch {
            let id = required(&pair[0], "id")?;
            ensure!(
                fields(&tx, id)? == pair[1],
                "Uma edição posterior impede desfazer o lote. Os cartões foram preservados."
            );
            save(&tx, id, &pair[0])?;
        }
        tx.execute("DELETE FROM study_undo WHERE id=?", [key])?;
        tx.commit()?;
        return Ok(Value::Null);
    }
    let mut batch = Vec::new();
    for item in p["changes"].as_array().context("Seleção inválida.")? {
        let id = required(item, "id")?;
        let before = fields(&tx, id)?;
        if let Some(expected) = item["before"].as_object() {
            for (k, value) in expected {
                ensure!(before[k] == *value, "O cartão mudou. Atualize a prévia.");
            }
        }
        let mut after = before.clone();
        for k in [
            "term",
            "reading",
            "definition",
            "memo",
            "overrideLevel",
            "favorite",
            "flag",
            "deferred",
        ] {
            if item[k].is_null() {
                continue;
            }
            if matches!(k, "term" | "definition" | "reading" | "memo") {
                let t = item[k].as_str().context("Texto inválido.")?;
                ensure!(
                    !matches!(k, "term" | "definition") || !t.trim().is_empty(),
                    "Preencha o termo e a definição."
                );
                if k == "definition" && after[k] != item[k] {
                    after["rich"] = json!("")
                }
                if k == "memo" && after[k] != item[k] {
                    after["richMemo"] = json!("")
                }
            }
            after[k] = item[k].clone();
        }
        save(&tx, id, &after)?;
        batch.push(json!([before, fields(&tx, id)?]));
    }
    ensure!(!batch.is_empty(), "Selecione cartões.");
    let key = uuid::Uuid::new_v4().to_string();
    tx.execute(
        "INSERT INTO study_undo VALUES(?,?)",
        params![key, serde_json::to_string(&batch)?],
    )?;
    tx.execute("DELETE FROM study_undo WHERE rowid NOT IN(SELECT rowid FROM study_undo ORDER BY rowid DESC LIMIT 8)",[])?;
    tx.commit()?;
    Ok(json!(key))
}

// A cancellation survives imports even when it arrives before the answer.
pub fn cancelled(c: &Connection, id: &str) -> Result<bool> {
    Ok(
        c.prepare_cached("SELECT 1 FROM review_void WHERE review=?")?
            .exists([id])?,
    )
}
pub fn cancel(c: &Connection, v: &Value) -> Result<bool> {
    let id = required(v, "review")?;
    let card = required(v, "card")?;
    let original = v["original"].as_i64().context("Revisão inválida.")?;
    let at = v["stamp"].as_i64().context("Cancelamento inválido.")?;
    ensure!(
        original >= 0 && at >= 0 && at <= stamp() + 86400000,
        "Data inválida."
    );
    ensure!(
        !c.prepare_cached("SELECT 1 FROM reviews WHERE id=? AND (card<>? OR stamp<>?)")?
            .exists(params![id, card, original])?,
        "Cancelamento divergente."
    );
    ensure!(
        !c.prepare_cached("SELECT 1 FROM review_void WHERE review=? AND (card<>? OR original<>?)")?
            .exists(params![id, card, original])?,
        "Cancelamento incompatível."
    );
    let inserted = c.execute(
        "INSERT OR IGNORE INTO review_void(review,card,stamp,original) VALUES(?,?,?,?)",
        params![id, card, at, original],
    )?;
    Ok(c.execute(
        "DELETE FROM reviews WHERE id=? AND card=?",
        params![id, card],
    )? > 0
        || inserted > 0)
}
pub fn undo(c: &mut Connection, p: &Value) -> Result<Value> {
    let tx = c.transaction_with_behavior(TransactionBehavior::Immediate)?;
    let card = required(p, "card")?;
    let id = required(p, "id")?;
    let session = required(p, "session")?;
    let latest: Option<(String, i64)> = tx
        .query_row(
            "SELECT id,stamp FROM reviews WHERE card=? ORDER BY stamp DESC,id DESC LIMIT 1",
            [card],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .optional()?;
    let (last, original) = latest.context("Nenhuma resposta para desfazer.")?;
    ensure!(
        id == last,
        "Há uma resposta posterior neste cartão. O histórico foi preservado."
    );
    ensure!(tx.prepare("SELECT 1 FROM review_context x JOIN reviews r ON r.id=x.review JOIN cards c ON c.id=r.card WHERE x.review=? AND json_extract(x.payload,'$.session')=? AND c.deck=? AND c.id NOT IN(SELECT card FROM card_trash)")?.exists(params![id,session,required(p,"deck")?])?,"Sessão ou baralho alterado.");
    ensure!(!tx.prepare("SELECT 1 FROM reviews r JOIN review_context x ON x.review=r.id WHERE r.stamp>? AND json_extract(x.payload,'$.session')=?")?.exists(params![original,session])?,"Desfaça primeiro a última resposta da sessão.");
    let v = json!({"review":id,"card":card,"stamp":stamp(),"original":original});
    cancel(&tx, &v)?;
    review::replay(&tx, card)?;
    event(&tx, "reviewVoid", id, &v)?;
    tx.commit()?;
    Ok(v)
}
pub fn memory(s: f32, d: f32, f: f32) -> MemoryState {
    MemoryState {
        stability: s,
        difficulty: d,
        stability_fast: if f > 0. { f } else { s },
    }
}
pub fn enrich(cards: &mut [Value]) {
    let fs = FSRS::default();
    let now = stamp();
    for row in cards {
        if let (Some(s), Some(d)) = (row["stability"].as_f64(), row["difficulty"].as_f64()) {
            if s <= 0. {
                continue;
            }
            let m = memory(
                s as f32,
                d as f32,
                row["fast"].as_f64().unwrap_or_default() as f32,
            );
            let elapsed =
                ((now - row["last_review"].as_i64().unwrap_or(now)).max(0) / 60_000) as f32 / 1440.;
            row["recall"] = json!(fs.current_retrievability(m, elapsed));
            row["s90"] = json!(fs.s90(m));
            row["curve"] = json!(
                [0., 1., 3., 7., 14., 30., 60., 90.].map(|day| fs.current_retrievability(m, day))
            );
        }
    }
}
