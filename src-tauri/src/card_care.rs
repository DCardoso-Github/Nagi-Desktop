use super::*;

// Order metadata travels with the card. Example ids resolve only within their owning card.
// During a merge, example rows can arrive after the card.
pub fn order(c: &Connection, id: &str, raw: &str, local: bool) -> Result<()> {
    ensure!(raw.len() <= 128 * 1024, "Ordem muito longa.");
    if !raw.is_empty() {
        let ids: Vec<String> = serde_json::from_str(raw)?;
        let mut seen = std::collections::HashSet::new();
        ensure!(!ids.is_empty(), "Lista de exemplos vazia.");
        for item in &ids {
            ensure!(
                !item.is_empty() && seen.insert(item),
                "Exemplo inválido ou repetido."
            );
            if local {
                ensure!(
                    c.prepare_cached("SELECT 1 FROM examples WHERE card=? AND id=?")?
                        .exists(params![id, item])?,
                    "A lista de exemplos mudou. Abra o cartão novamente."
                );
            }
        }
    }
    c.execute("INSERT INTO example_sort(card,active,previous) SELECT ?1,?2,'' WHERE ?2<>'' OR EXISTS(SELECT 1 FROM example_sort WHERE card=?1)
        ON CONFLICT(card) DO UPDATE SET previous=active,active=excluded.active WHERE active<>excluded.active",params![id,raw])?;
    Ok(())
}

pub fn inspect(c: &Connection) -> Result<Value> {
    let mut missing = Vec::new();
    let mut stmt=c.prepare("SELECT 'word',id,word_audio FROM cards WHERE word_audio<>'' AND id NOT IN(SELECT card FROM card_trash)
      UNION ALL SELECT 'voice',id,voice FROM examples WHERE voice<>'' AND card NOT IN(SELECT card FROM card_trash)
      UNION ALL SELECT 'image',id,image FROM examples WHERE image<>'' AND card NOT IN(SELECT card FROM card_trash)")?;
    let mut found = stmt.query([])?;
    while let Some(row) = found.next()? {
        let path: String = row.get(2)?;
        let size = std::fs::metadata(path)
            .ok()
            .filter(|m| m.is_file())
            .map(|m| m.len());
        if size.is_none_or(|n| n < 44) {
            let key: String = row.get(0)?;
            let id: String = row.get(1)?;
            missing.push(format!("{key}:{id}"));
            if key != "word" && size.is_some() {
                missing.push(format!("empty:{id}"));
            }
        }
    }
    Ok(json!(missing))
}

pub fn repair(c: &mut Connection, p: &Value) -> Result<Value> {
    let rows = p["changes"].as_array().context("Escolha os cartões.")?;
    ensure!(
        !rows.is_empty() && rows.len() <= 500,
        "Selecione de 1 a 500 correções."
    );
    let tx = c.transaction()?;
    for r in rows {
        let sentence = required(r, "sentence")?;
        let word = required(r, "target")?;
        let from = r["from"].as_i64().context("Posição ausente")?;
        let to = r["to"].as_i64().context("Posição ausente")?;
        let pos = sentence.find(word).context("Destaque ausente")?;
        ensure!(
            sentence.rfind(word) == Some(pos)
                && sentence[..pos].encode_utf16().count() as i64 == to,
            "O destaque precisa de conferência manual."
        );
        let (a, b) = if p["undo"] == true {
            (to, from)
        } else {
            (from, to)
        };
        let n=tx.execute("UPDATE examples SET offset16=? WHERE id=? AND card=? AND offset16=? AND sentence=? AND target=?
            AND card NOT IN(SELECT card FROM card_trash)",params![b,required(r,"id")?,required(r,"card")?,a,sentence,word])?;
        ensure!(n == 1, "O cartão mudou. Abra o diagnóstico novamente.");
    }
    tx.commit()?;
    Ok(json!(true))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn reversible_highlight_and_order() -> Result<()> {
        let mut db = Connection::open_in_memory()?;
        db.execute_batch(
            "CREATE TABLE examples(id TEXT,card TEXT,offset16 INTEGER,sentence TEXT,target TEXT);
        CREATE TABLE example_sort(card TEXT PRIMARY KEY,active TEXT,previous TEXT);
        CREATE TABLE card_trash(card TEXT);
        INSERT INTO examples VALUES('a','c',0,'🌊水','水'),('b','c',0,'水','水');",
        )?;
        order(&db, "c", r#"["a","b"]"#, true)?;
        order(&db, "c", r#"["b","a"]"#, true)?;
        assert!(order(&db, "c", r#"["z"]"#, true).is_err());
        assert_eq!(
            db.query_row("SELECT previous FROM example_sort", [], |r| r
                .get::<_, String>(0))?,
            r#"["a","b"]"#
        );
        let change = json!({"id":"a","card":"c","sentence":"🌊水","target":"水","from":0,"to":2});
        let pos = |db: &Connection| {
            db.query_row("SELECT offset16 FROM examples WHERE id='a'", [], |r| {
                r.get::<_, i64>(0)
            })
        };
        assert!(repair(&mut db, &json!({"changes":[change,change]})).is_err());
        assert_eq!(pos(&db)?, 0);
        repair(&mut db, &json!({"changes":[change]}))?;
        assert_eq!(pos(&db)?, 2);
        repair(&mut db, &json!({"changes":[change],"undo":true}))?;
        assert_eq!(pos(&db)?, 0);
        Ok(())
    }
}
