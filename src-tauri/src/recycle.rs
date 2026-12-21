use super::*;
use rusqlite::TransactionBehavior;

// Keep the actual rows and their foreign keys intact. A deck deletion owns only
// the cards still active at that moment, never cards trashed separately.
pub const SCHEMA:&str="
CREATE TABLE IF NOT EXISTS card_trash(card TEXT PRIMARY KEY REFERENCES cards(id) ON DELETE CASCADE,stamp INTEGER NOT NULL,batch TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS trash_group ON card_trash(batch);
CREATE TABLE IF NOT EXISTS deck_trash(batch TEXT PRIMARY KEY,deck TEXT NOT NULL,stamp INTEGER NOT NULL,names TEXT NOT NULL);";

pub fn list(c: &Connection) -> Result<Value> {
    rows(c,"SELECT t.card id,c.term name,c.deck,t.stamp,1 amount,'card' kind FROM card_trash t JOIN cards c ON c.id=t.card WHERE t.batch=''
    UNION ALL SELECT d.batch,d.deck,d.deck,d.stamp,(SELECT count(*) FROM card_trash WHERE batch=d.batch),'deck' FROM deck_trash d ORDER BY stamp DESC,name",[])
}
pub fn change(c: &mut Connection, p: &Value) -> Result<Value> {
    let tx = c.transaction_with_behavior(TransactionBehavior::Immediate)?;
    let now = stamp();
    match required(p, "op")? {
        "cards" => {
            let ids = p["ids"]
                .as_array()
                .filter(|a| !a.is_empty())
                .context("Selecione os cartões.")?;
            for id in ids {
                let card = id.as_str().context("Cartão inválido")?;
                tx.execute("INSERT INTO card_trash VALUES(?,?,'')", params![card, now])?;
                tx.execute("INSERT OR IGNORE INTO settings SELECT 'learn:deck:'||deck,'1' FROM cards WHERE id=?",[card])?;
            }
        }
        "deck" => {
            let name = required(p, "deck")?;
            let key = uuid::Uuid::new_v4().to_string();
            let names:String=tx.query_row("WITH names(name) AS (
               SELECT deck FROM cards WHERE id NOT IN (SELECT card FROM card_trash)
               UNION SELECT substr(key,12) FROM settings WHERE substr(key,1,11)='learn:deck:')
               SELECT json_group_array(name) FROM names WHERE name=?1 OR substr(name,1,length(?1)+2)=?1||'::'",[name],|r|r.get(0))?;
            ensure!(names != "[]", "O baralho já foi removido.");
            let count=tx.execute("INSERT INTO card_trash SELECT id,?1,?2 FROM cards WHERE deck IN (SELECT value FROM json_each(?3)) AND id NOT IN (SELECT card FROM card_trash)",params![now,key,names])?;
            ensure!(
                Some(count as u64) == p["count"].as_u64(),
                "A quantidade de cartões mudou. Confira o baralho novamente."
            );
            tx.execute(
                "DELETE FROM settings WHERE key IN (SELECT 'learn:deck:'||value FROM json_each(?))",
                [&names],
            )?;
            tx.execute(
                "INSERT INTO deck_trash VALUES(?,?,?,?)",
                params![key, name, now, names],
            )?;
        }
        "restore" => {
            let ids = p["ids"]
                .as_array()
                .filter(|a| !a.is_empty())
                .context("Selecione o que restaurar.")?;
            for item in ids {
                let id = required(item, "id")?;
                if required(item, "kind")? == "deck" {
                    tx.execute("INSERT OR IGNORE INTO settings SELECT 'learn:deck:'||j.value,'1' FROM deck_trash d, json_each(d.names) j WHERE d.batch=?",[id])?;
                    tx.execute("DELETE FROM card_trash WHERE batch=?", [id])?;
                    ensure!(
                        tx.execute("DELETE FROM deck_trash WHERE batch=?", [id])? == 1,
                        "Baralho ausente na lixeira."
                    );
                } else {
                    ensure!(
                        tx.execute("DELETE FROM card_trash WHERE card=? AND batch=''", [id])? == 1,
                        "Cartão ausente na lixeira."
                    );
                }
            }
        }
        _ => bail!("Operação desconhecida."),
    }
    event(&tx, "recycle", text(p, "op"), p)?;
    tx.commit()?;
    Ok(json!(true))
}
