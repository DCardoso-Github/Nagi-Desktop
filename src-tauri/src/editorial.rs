//! Optional editorial relationships on the v8 profile. Only explicit links are
//! stored. Existing parts, files, import decisions and reading state stay intact.
use super::*;
use rusqlite::{OptionalExtension, TransactionBehavior};
use std::collections::BTreeSet;
pub(crate) mod navigation;

pub const SCHEMA: &str = "
CREATE TABLE IF NOT EXISTS editorial_groups(
  id TEXT PRIMARY KEY NOT NULL, scope TEXT NOT NULL CHECK(scope IN ('adaptation','franchise')),
  title TEXT NOT NULL, UNIQUE(id,scope)
);
CREATE TABLE IF NOT EXISTS editorial_members(
  work TEXT NOT NULL REFERENCES works(id) ON DELETE CASCADE, scope TEXT NOT NULL, group_id TEXT NOT NULL,
  PRIMARY KEY(work,scope), FOREIGN KEY(group_id,scope) REFERENCES editorial_groups(id,scope)
);
CREATE INDEX IF NOT EXISTS editorial_group_items ON editorial_members(group_id,work);
CREATE TABLE IF NOT EXISTS editorial_changes(
  revision INTEGER PRIMARY KEY AUTOINCREMENT, request TEXT UNIQUE NOT NULL, digest TEXT NOT NULL
);";

pub fn revision(c: &Connection) -> Result<i64> {
    Ok(c.query_row("SELECT coalesce(max(revision),0) FROM editorial_changes", [], |r| r.get(0))?)
}

fn identifiers(p: &Value, key: &str) -> Result<BTreeSet<String>> {
    let input = p[key].as_array().context("Seleção inválida.")?;
    let mut ids = BTreeSet::new();
    for item in input {
        let id = item.as_str().context("ID de obra inválido.")?;
        ensure!(!id.is_empty() && ids.insert(id.to_string()), "Confira os itens repetidos.");
    }
    Ok(ids)
}

pub fn save(c: &mut Connection, p: &Value) -> Result<Value> {
    use sha2::{Digest, Sha256};
    let request = required(p, "request")?;
    let scope = required(p, "scope")?;
    ensure!(uuid::Uuid::parse_str(request).is_ok(), "Operação de organização inválida.");
    ensure!(matches!(scope, "adaptation" | "franchise"), "Tipo de vínculo inválido.");
    let selected = identifiers(p, "selected")?;
    let previous = identifiers(p, "previous")?;
    let auto = p["automatic"] == true;
    let title = text(p,"title").trim();
    let group = text(p,"id");
    let digest = format!("{:x}", Sha256::digest(serde_json::to_vec(p)?));
    let tx = c.transaction_with_behavior(TransactionBehavior::Immediate)?;
    if let Some((version, saved)) = tx.query_row(
        "SELECT revision,digest FROM editorial_changes WHERE request=?", [request],
        |r| Ok((r.get::<_,i64>(0)?,r.get::<_,String>(1)?))
    ).optional()? {
        ensure!(digest == saved, "A operação já foi usada com outra seleção.");
        return Ok(json!({"revision":version}));
    }
    let current = revision(&tx)?;
    if p["revision"].as_i64() != Some(current) {
        return Ok(json!({"conflict":true,"revision":current}));
    }
    ensure!(!previous.is_empty(), "A obra de origem não está mais disponível.");
    ensure!(!auto || selected.is_empty(), "Confira os vínculos antes de restaurar.");
    if !group.is_empty() {
        let members = rows(&tx, "SELECT m.work FROM editorial_members m JOIN works w ON w.id=m.work
            WHERE m.group_id=? AND m.scope=? AND w.kind<>'Estudo'
            AND NOT EXISTS (SELECT 1 FROM settings WHERE key='trash:'||w.id)", params![group,scope])?;
        let ids: BTreeSet<_> = members.as_array().unwrap().iter()
            .map(|m| text(m,"work").to_owned()).collect();
        ensure!(ids == previous, "O grupo mudou. Confira a composição atual.");
    }
    let mut format = None;
    let mut franchise = None;
    for id in previous.union(&selected) {
        let kind: String = tx.query_row("SELECT kind FROM works WHERE id=? AND kind<>'Estudo'
            AND NOT EXISTS(SELECT 1 FROM settings WHERE key='trash:'||works.id)",[id],|r|r.get(0))
            .context("Um item foi removido. Confira a seleção.")?;
        if scope == "adaptation" && selected.contains(id) {
            ensure!(format.get_or_insert(kind.clone()) == &kind, "Use uma franquia para reunir formatos diferentes.");
            let assigned: Option<String> = tx.query_row(
                "SELECT group_id FROM editorial_members WHERE scope='franchise' AND work=?",
                [id], |r| r.get(0)
            ).optional()?;
            if let Some(family) = assigned {
                ensure!(franchise.get_or_insert(family.clone()) == &family,
                    "Confira os vínculos de franquia antes de reunir estas obras.");
            }
        }
    }
    let key = if group.is_empty() { uuid::Uuid::new_v4().to_string() } else { group.to_string() };
    if !selected.is_empty() {
        ensure!(!title.is_empty() && title.chars().count() <= 160 && !title.chars().any(char::is_control),
            "Confira o nome do grupo.");
        tx.execute("INSERT INTO editorial_groups(id,scope,title) VALUES(?,?,?)
            ON CONFLICT(id) DO UPDATE SET title=excluded.title",params![key,scope,title])?;
    }
    for id in previous.union(&selected) {
        tx.execute("DELETE FROM editorial_members WHERE work=? AND scope=?",params![id,scope])?;
        navigation::clear_link(&tx, id, scope)?;
        if selected.contains(id) {
            tx.execute("INSERT INTO editorial_members(work,scope,group_id) VALUES(?,?,?)",params![id,scope,key])?;
        }
        if scope == "adaptation" {
            tx.execute("DELETE FROM settings WHERE key='series:'||?",[id])?;
            if !auto && !selected.contains(id) {
                tx.execute("INSERT INTO settings(key,value) VALUES('series:'||?,'-')",[id])?;
            }
        }
    }
    tx.execute("DELETE FROM editorial_groups WHERE NOT EXISTS
        (SELECT 1 FROM editorial_members WHERE group_id=editorial_groups.id)",[])?;
    tx.execute("INSERT INTO editorial_changes(request,digest) VALUES(?,?)",params![request,digest])?;
    let version = revision(&tx)?;
    tx.commit()?;
    Ok(json!({"revision":version}))
}
