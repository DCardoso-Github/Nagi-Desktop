//! The v2 operation log is additive. Existing work, review and session IDs never change.
use super::*;
use rusqlite::OptionalExtension;

pub(crate) fn publish(db: &Connection) -> Result<Value> {
    let mut out = json!({});
    let mut stmt = db.prepare("SELECT key,value FROM settings WHERE key GLOB 'v02:*'")?;
    for row in stmt.query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)))? {
        let (key, body) = row?;
        out[&key[4..]] = serde_json::from_str(&body)?;
    }
    Ok(out)
}
fn valid(id: &str) -> bool {
    !id.is_empty()
        && id.len() <= 150
        && id
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
}
pub(crate) fn generation(db: &Connection, work: &str) -> Result<String> {
    Ok(db
        .query_row(
            "SELECT json_extract(value,'$.id') FROM settings WHERE key=?",
            [format!("v2gen:{work}")],
            |r| r.get(0),
        )
        .optional()?
        .unwrap_or_default())
}
fn version(op: &Value) -> (i64, i64, &str) {
    (
        op["at"].as_i64().unwrap_or(0),
        op["seq"].as_i64().unwrap_or(0),
        text(op, "id"),
    )
}
pub(crate) fn apply(db: &Connection, op: &Value) -> Result<()> {
    let key = required(op, "id")?;
    let work = required(op, "work")?;
    let kind = required(op, "kind")?;
    ensure!(
        op["v"] == 2
            && valid(key)
            && work.len() <= 256
            && version(op).0 > 0
            && matches!(
                kind,
                "edit" | "remove" | "entry" | "archive" | "personal" | "evidence" | "reset"
            ),
        "Registro de coleção inválido."
    );
    let setting = format!("v02:{key}");
    let old: Option<String> = db
        .query_row("SELECT value FROM settings WHERE key=?", [&setting], |r| {
            r.get(0)
        })
        .optional()?;
    if let Some(body) = old {
        let previous: Value = serde_json::from_str(&body)?;
        if version(&previous) >= version(op)
            || text(&previous, "work") != work
            || kind != "evidence"
        {
            return Ok(());
        }
    }
    if kind == "reset" {
        for id in op["ids"]
            .as_array()
            .context("Escolha as partes.")?
            .iter()
            .filter_map(Value::as_str)
        {
            let generation_key = format!("v2gen:{id}");
            let prev: Option<String> = db
                .query_row(
                    "SELECT value FROM settings WHERE key=?",
                    [&generation_key],
                    |r| r.get(0),
                )
                .optional()?;
            if let Some(body) = prev {
                let previous: Value = serde_json::from_str(&body)?;
                if version(&previous) >= version(op) {
                    continue;
                }
            }
            db.execute(
                "INSERT OR REPLACE INTO settings VALUES(?,?)",
                params![generation_key, json!({"at":op["at"],"id":key}).to_string()],
            )?;
            db.execute("UPDATE works SET progress='',position=0,status='Planejada',changed=max(changed,?) WHERE id=?",params![version(op).0,id])?;
            db.execute("UPDATE tracking SET units=0 WHERE work=?", [id])?;
            if db
                .prepare("SELECT 1 FROM sqlite_master WHERE name='reader_checkpoint'")?
                .exists([])?
            {
                db.execute("DELETE FROM reader_checkpoint WHERE work=?", [id])?;
            }
        }
    }
    db.execute(
        "INSERT OR REPLACE INTO settings VALUES(?,?)",
        params![setting, op.to_string()],
    )?;
    Ok(())
}
pub(crate) fn save(db: &mut Connection, p: &Value) -> Result<Value> {
    let tx = db.transaction()?;
    for w in p["create"].as_array().into_iter().flatten() {
        tx.execute(
            "INSERT INTO works(id,title,kind,status,changed) VALUES(?,?,?,'Planejada',?)",
            params![
                required(w, "id")?,
                required(w, "title")?,
                required(w, "kind")?,
                stamp()
            ],
        )?;
    }
    for op in p["ops"].as_array().context("Registro ausente.")? {
        let w = required(op, "work")?;
        ensure!(
            tx.prepare("SELECT 1 FROM works WHERE id=?")?.exists([w])?,
            "Obra não encontrada."
        );
        ensure!(
            text(op, "gen") == generation(&tx, w)?,
            "O progresso mudou em outro aparelho. Reabra a biblioteca."
        );
        apply(&tx, op)?;
        event(&tx, "collectionV2", w, &json!({"id":op["id"]}))?;
    }
    tx.commit()?;
    Ok(json!(true))
}

// The first activation creates a verified snapshot without copying any media.
// A standalone marker keeps the original schema readable by the importer.
pub(crate) fn activate(c: &Connection, root: &Path, existing: bool) -> Result<()> {
    if c.prepare("SELECT 1 FROM settings WHERE key='collection-v2-schema'")?
        .exists([])?
    {
        return Ok(());
    }
    if existing {
        let backup = root.join(format!(
            "study-antes-da-colecao-{}.sqlite",
            uuid::Uuid::new_v4()
        ));
        c.backup(
            rusqlite::MAIN_DB,
            &backup,
            None::<fn(rusqlite::backup::Progress)>,
        )?;
        let copy =
            Connection::open_with_flags(&backup, rusqlite::OpenFlags::SQLITE_OPEN_READ_ONLY)?;
        ensure!(
            copy.query_row("PRAGMA integrity_check", [], |r| r.get::<_, String>(0))? == "ok",
            "Falha ao verificar a cópia da coleção."
        );
    }
    c.execute(
        "INSERT OR IGNORE INTO settings VALUES('collection-v2-schema','2')",
        [],
    )?;
    Ok(())
}
