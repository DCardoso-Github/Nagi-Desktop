use super::*;
use rusqlite::TransactionBehavior;

pub fn migrate(c: &Connection) -> Result<()> {
    c.execute_batch("
        CREATE TABLE IF NOT EXISTS learning_cards(
          usage TEXT PRIMARY KEY, card TEXT NOT NULL UNIQUE REFERENCES cards(id) ON DELETE CASCADE);
        CREATE TABLE IF NOT EXISTS review_examples(
          review TEXT PRIMARY KEY REFERENCES reviews(id) ON DELETE CASCADE,
          example TEXT NOT NULL REFERENCES examples(id) ON DELETE CASCADE);
        CREATE TABLE IF NOT EXISTS learning_attempts(
          id TEXT PRIMARY KEY, topic TEXT NOT NULL, activity TEXT NOT NULL, skill TEXT NOT NULL,
          context TEXT NOT NULL, stamp INTEGER NOT NULL, result TEXT NOT NULL, hint INTEGER NOT NULL,
          origin TEXT NOT NULL, answer TEXT NOT NULL);
        CREATE INDEX IF NOT EXISTS attempts_by_time ON learning_attempts(stamp);
        CREATE INDEX IF NOT EXISTS attempts_by_topic ON learning_attempts(topic,stamp);
        PRAGMA user_version=8;
    ")?;
    // The original definition may have been edited since installation. The original sense hash is immutable.
    let mut add=c.prepare("INSERT OR IGNORE INTO learning_cards SELECT ?1,id FROM cards WHERE source='Nagi' AND sense=?2")?;
    for line in include_str!("legacy_lessons.txt").lines() {
        let mut parts = line.split('|');
        let usage = parts.nth(1).context("Mapa de lições incompleto")?;
        add.execute(params![
            usage,
            parts.next().context("Identificador antigo ausente")?
        ])?;
    }
    Ok(())
}
pub fn validate_deck(name: &str) -> Result<()> {
    ensure!(
        name.len() <= 220
            && name.split("::").all(|s| !s.trim().is_empty()
                && s == s.trim()
                && !s.contains(':')
                && !s.contains(['\n', '\r'])),
        "Use :: para separar os níveis do baralho."
    );
    Ok(())
}
pub fn deck(c: &mut Connection, p: &Value) -> Result<Value> {
    let tx = c.transaction_with_behavior(TransactionBehavior::Immediate)?;
    let name = required(p, "name")?.trim();
    let old = text(p, "old").trim();
    validate_deck(name)?;
    let prefix = "learn:deck:";
    let exists = |s: &str| -> Result<bool> {
        Ok(tx
            .prepare(
                "SELECT 1 FROM cards WHERE deck=?1 AND id NOT IN (SELECT card FROM card_trash) UNION ALL SELECT 1 FROM settings WHERE key=?2",
            )?
            .exists(params![s, format!("{prefix}{s}")])?)
    };
    ensure!(!exists(name)?, "Já existe um baralho com esse nome.");
    if !old.is_empty() {
        ensure!(!name.starts_with(&format!("{old}::")), "Destino inválido");
        let mut list=tx.prepare("SELECT deck FROM cards WHERE id NOT IN (SELECT card FROM card_trash) UNION SELECT substr(key,length(?1)+1) FROM settings WHERE substr(key,1,length(?1))=?1")?;
        let all = list
            .query_map([prefix], |r| r.get::<_, String>(0))?
            .collect::<rusqlite::Result<Vec<_>>>()?;
        ensure!(
            all.iter()
                .any(|s| s == old || s.starts_with(&format!("{old}::"))),
            "Baralho não encontrado"
        );
        for deck in all
            .into_iter()
            .filter(|s| s == old || s.starts_with(&format!("{old}::")))
        {
            let to = format!("{name}{}", &deck[old.len()..]);
            ensure!(!exists(&to)?, "Já existe um sub-baralho nesse destino.");
            tx.execute("UPDATE cards SET deck=? WHERE deck=? AND id NOT IN (SELECT card FROM card_trash)", params![to, deck])?;
            tx.execute(
                "UPDATE settings SET key=? WHERE key=?",
                params![format!("{prefix}{to}"), format!("{prefix}{deck}")],
            )?;
        }
    }
    tx.execute(
        "INSERT OR IGNORE INTO settings VALUES(?,'1')",
        [format!("{prefix}{name}")],
    )?;
    if old.is_empty() { tx.commit()?; }
    else {
        let keys=tx.prepare("SELECT id FROM cards WHERE (deck=?1 OR substr(deck,1,length(?1)+2)=?1||'::') AND id NOT IN (SELECT card FROM card_trash)")?
            .query_map([name],|row|row.get::<_,String>(0))?.collect::<rusqlite::Result<Vec<_>>>()?;
        card_media::finish(tx,Some(&keys))?;
    }
    Ok(json!(true))
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    #[ignore = "Usa uma cópia temporária de uma coleção local indicada para validação"]
    fn check_copy() -> Result<()> {
        use rusqlite::OpenFlags;
        let original = Connection::open_with_flags(
            std::env::var("NAGI_VERIFY_DATABASE")?,
            OpenFlags::SQLITE_OPEN_READ_ONLY,
        )?;
        let root = std::env::temp_dir().join(format!("nagi-migration-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&root)?;
        let file = root.join("study.sqlite");
        original.backup(
            rusqlite::MAIN_DB,
            &file,
            None::<fn(rusqlite::backup::Progress)>,
        )?;
        let inspect = |c: &Connection| -> Result<Vec<(String, i64, String)>> {
            use sha2::{Digest, Sha256};
            let mut result = vec![];
            for t in [
                "cards",
                "tags",
                "examples",
                "works",
                "reviews",
                "settings",
                "anki_media",
                "sessions",
                "changes",
                "annotations",
            ] {
                let mut stmt = c.prepare(&format!("SELECT * FROM {t} ORDER BY rowid"))?;
                let mut cursor = stmt.query([])?;
                let mut hashes = Sha256::new();
                let mut n = 0;
                while let Some(row) = cursor.next()? {
                    for i in 0..row.as_ref().column_count() {
                        match row.get_ref(i)? {
                            ValueRef::Text(b) | ValueRef::Blob(b) => {
                                hashes.update(b.len().to_le_bytes());
                                hashes.update(b);
                            }
                            x => hashes.update(format!("{x:?}").as_bytes()),
                        }
                    }
                    n += 1;
                }
                result.push((t.to_string(), n, format!("{:x}", hashes.finalize())))
            }
            Ok(result)
        };
        let before = inspect(&Connection::open(&file)?)?;
        for _ in 0..2 {
            let db = data::open(&root)?;
            assert_eq!(before, inspect(&db)?);
            assert_eq!(
                db.query_row("PRAGMA integrity_check", [], |r| r.get::<_, String>(0))?,
                "ok"
            );
        }
        let backups = std::fs::read_dir(&root)?
            .flatten()
            .filter(|x| x.file_name().to_string_lossy().starts_with("study-antes-"))
            .collect::<Vec<_>>();
        assert_eq!(backups.len(), 1);
        let restored = root.join("restored.sqlite");
        std::fs::copy(backups[0].path(), &restored)?;
        assert_eq!(inspect(&Connection::open(restored)?)?, before);
        for (table, n, _) in before {
            println!("{table}: {n}");
        }
        std::fs::remove_dir_all(&root)?;
        Ok(())
    }
    #[test]
    fn deck_is_part_of_card_identity() -> Result<()> {
        let root = std::env::temp_dir()
            .join("nagi-test")
            .join(uuid::Uuid::new_v4().to_string());
        {
            let mut c = data::open(&root)?;
            let w = online::bookmark(
                &mut c,
                &json!({"site":"Netflix","title":"Exemplo","at":2,"body":"猫"}),
            )?;
            let mut p = json!({"work":w["work"],"term":"猫","target":"猫","reading":"ねこ","definition":"gato","source":"Pessoal","kind":"term","deck":"Um::N5","sentence":"猫","pos":2,"offset16":0,"lazy":true});
            let a = data::capture(&root, &mut c, &p)?;
            p["deck"] = json!("Dois::N5");
            p["card"] = a["card"].clone();
            assert!(data::capture(&root, &mut c, &p).is_err());
            p["card"] = json!("");
            let b = data::capture(&root, &mut c, &p)?;
            assert_ne!(a["card"], b["card"]);
            assert_eq!(data::capture(&root, &mut c, &p)?["duplicate"], true);
        }
        std::fs::remove_dir_all(root)?;
        Ok(())
    }

    #[test]
    fn capture_grammar_review_round_trip() -> Result<()> {
        let root = std::env::temp_dir()
            .join("nagi-test")
            .join(uuid::Uuid::new_v4().to_string());
        {
            let mut c = data::open(&root)?;
            let marker = online::bookmark(
                &mut c,
                &json!({"site":"Netflix","title":"Exemplo","at":6,"body":"窓が開いている。"}),
            )?;
            let p = json!({"work":marker["work"],"term":"ている","reading":"ている","target":"ている","sentence":"窓が開いている。","pos":6,"offset16":4,"definition":"Estado","deck":"Gramática::N5","kind":"grammar","ref":"nagi:g.teiru.state","source":"Nagi","lazy":true});
            let card = data::capture(&root, &mut c, &p)?;
            assert_eq!(data::capture(&root, &mut c, &p)?["duplicate"], true);
            let mut v =
                json!({"card":card["card"],"id":"r1","reps":0,"grade":3,"example":"unknown"});
            assert!(review::grade(&mut c, &v).is_err());
            v["example"] = card["example"].clone();
            review::grade(&mut c, &v)?;
            assert_eq!(review::grade(&mut c, &v)?["repeat"], true);
        }
        let snap = execute(&root, "snapshot", &json!({}), None)?;
        assert_eq!(snap["cards"][0]["usage"], "g.teiru.state");
        assert_eq!(snap["cards"][0]["reps"], 1);
        assert_eq!(snap["reviews"][0]["example"], snap["examples"][0]["id"]);
        assert_eq!(snap["examples"][0]["pos"], 6.0);
        std::fs::remove_dir_all(root)?;
        Ok(())
    }
    #[test]
    fn migration_preserves_schedule_and_edits() -> Result<()> {
        let mut c = Connection::open_in_memory()?;
        c.execute_batch(include_str!("schema.sql"))?;
        let digest = include_str!("legacy_lessons.txt")
            .lines()
            .nth(23)
            .unwrap()
            .split('|')
            .last()
            .unwrap();
        c.execute("INSERT INTO cards(id,sense,term,reading,definition,source,created,word_audio,word_synth,deck,kind,due,stability) VALUES('a',?,'ている','ている','pessoal','Nagi',0,'voz',0,'Meu','grammar',543,19)",[digest])?;
        let before = rows(&c, "SELECT * FROM cards", [])?;
        {
            let tx = c.transaction()?;
            migrate(&tx)?;
            tx.rollback()?;
        }
        assert!(!c
            .prepare("SELECT name FROM sqlite_master WHERE name='learning_cards'")?
            .exists([])?);
        migrate(&c)?;
        migrate(&c)?;
        assert_eq!(
            rows(&c, "SELECT usage FROM learning_cards", [])?[0]["usage"],
            "g.teiru.action"
        );
        assert_eq!(before, rows(&c, "SELECT * FROM cards", [])?);
        Ok(())
    }
}
