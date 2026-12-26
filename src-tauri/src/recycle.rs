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

// Include cards inside a removed deck so that one entry can be recovered independently.
pub fn all(c:&Connection)->Result<Value> {
    rows(c,"SELECT t.card id,c.term name,c.reading,c.deck,t.stamp,1 amount,'card' kind,t.batch FROM card_trash t JOIN cards c ON c.id=t.card
       UNION ALL SELECT d.batch,d.deck,'',d.deck,d.stamp,(SELECT count(*) FROM card_trash WHERE batch=d.batch),'deck','' FROM deck_trash d
       UNION ALL SELECT w.id,w.title,'',w.kind,CAST(s.value AS INTEGER),1,'work','' FROM works w
          JOIN settings s ON s.key='trash:'||w.id WHERE w.kind<>'Estudo'
       ORDER BY stamp DESC,name",[])
}

fn purge_cards(tx:&Connection)->Result<()> {
    tx.execute_batch("
        INSERT OR IGNORE INTO purge_paths SELECT word_audio FROM cards WHERE id IN pending;
        INSERT OR IGNORE INTO purge_paths SELECT path FROM anki_media WHERE guid IN (SELECT guid FROM anki_notes WHERE card IN pending);
        INSERT OR IGNORE INTO purge_paths SELECT voice FROM examples WHERE card IN pending;
        INSERT OR IGNORE INTO purge_paths SELECT v.original FROM voice_variants v JOIN examples e ON v.example=e.id WHERE e.card IN pending;
        INSERT OR IGNORE INTO purge_paths SELECT v.enhanced FROM voice_variants v JOIN examples e ON v.example=e.id WHERE e.card IN pending;
        INSERT OR IGNORE INTO purge_paths SELECT image FROM examples WHERE card IN pending;
        DELETE FROM anki_media WHERE guid IN (SELECT guid FROM anki_notes WHERE card IN pending);
        DELETE FROM anki_notes WHERE card IN pending;
        DELETE FROM anki_context WHERE example IN (SELECT id FROM examples WHERE card IN pending);
        DELETE FROM proposals WHERE example IN (SELECT id FROM examples WHERE card IN pending);
        DELETE FROM example_source WHERE example IN (SELECT id FROM examples WHERE card IN pending);
        DELETE FROM changes WHERE object IN (SELECT id FROM examples WHERE card IN pending)
            OR object IN (SELECT id FROM reviews WHERE card IN pending) OR object IN pending;
        DELETE FROM reviews WHERE card IN pending;
        DELETE FROM examples WHERE card IN pending;
        DELETE FROM tags WHERE card IN pending;
        DELETE FROM offline_pack WHERE card IN pending;
        DELETE FROM settings WHERE key IN (SELECT 'suspended:'||id FROM pending);
        DELETE FROM cards WHERE id IN pending;")?;
    Ok(())
}

fn purge_work(tx:&Connection,id:&str)->Result<()> {
    // Only consider managed paths. A referenced card keeps its own media, plus the title as a source.
    tx.execute("INSERT OR IGNORE INTO purge_paths SELECT w.path FROM works w JOIN media_origins m ON w.id=m.work
       WHERE w.id=?1 AND m.source<>w.path UNION SELECT subtitle FROM works WHERE id=?1
       UNION SELECT path FROM narration WHERE work=?1",[id])?;
    tx.execute("DELETE FROM example_source WHERE example IN (SELECT id FROM examples WHERE work=?)",[id])?;
    if tx.prepare("SELECT 1 FROM sqlite_master WHERE name='comic_checks'")?.exists([])? {
        tx.execute("DELETE FROM comic_checks WHERE work=?",[id])?;
    }
    tx.execute("DELETE FROM chapter_sets WHERE book=?1 OR listening=?1",[id])?;
    tx.execute("DELETE FROM chapter_pending WHERE book=?",[id])?;
    tx.execute("DELETE FROM changes WHERE object=?1 OR object IN (SELECT id FROM sessions WHERE work=?1)",[id])?;
    for table in ["sessions","catalog","tracking","annotations","narration","parts","files","jobs","pages",
                  "shelves","passages","identifications","media_origins"] {
        tx.execute(&format!("DELETE FROM {table} WHERE work=?"),[id])?;
    }
    if tx.prepare("SELECT 1 FROM examples WHERE work=?")?.exists([id])? {
        tx.execute("UPDATE works SET kind='Estudo',path='',subtitle='',cover='',position=0,progress='',status='' WHERE id=?",[id])?;
    } else { tx.execute("DELETE FROM works WHERE id=?",[id])?; }
    Ok(())
}

// Validate membership, timestamps and deck counts inside one transaction. Never infer
// deletion from a visible filter or apply it to active cards with a matching deck name.
pub fn apply(c:&mut Connection,root:&Path,p:&Value)->Result<Value> {
    let erase=match required(p,"op")? {
        "restore"=>false, "purge" if p["confirmed"]==true=>true, _=>bail!("Confirme a operação.")
    };
    let items=p["items"].as_array().filter(|v|!v.is_empty()).context("Selecione itens na lixeira.")?;
    let tx=c.transaction_with_behavior(TransactionBehavior::Immediate)?;
    tx.execute_batch("CREATE TEMP TABLE pending(id TEXT PRIMARY KEY);
        CREATE TEMP TABLE purge_paths(path TEXT PRIMARY KEY);")?;
    for item in items {
        let key=required(item,"id")?;
        let stamp=item["stamp"].as_i64().context("Data inválida.")?;
        let stale="A lixeira mudou. Reabra e confira os itens.";
        match required(item,"kind")? {
            "work"=>{
                ensure!(tx.execute("DELETE FROM settings WHERE key='trash:'||?1 AND CAST(value AS INTEGER)=?2
                  AND EXISTS(SELECT 1 FROM works WHERE id=?1 AND kind<>'Estudo')",params![key,stamp])?==1,stale);
                if erase {purge_work(&tx,key)?}
            }
            "card"=>{
                ensure!(tx.execute("INSERT INTO pending SELECT card FROM card_trash WHERE card=? AND stamp=? AND batch=?",
                    params![key,stamp,text(item,"batch")])?==1,stale);
            }
            "deck"=>{
                if !erase {
                    tx.execute("INSERT OR IGNORE INTO settings SELECT 'learn:deck:'||j.value,'1'
                        FROM deck_trash d,json_each(d.names) j WHERE d.batch=?",[key])?;
                }
                ensure!(tx.execute("DELETE FROM deck_trash WHERE batch=? AND stamp=?",params![key,stamp])?==1,stale);
                let n=tx.execute("INSERT INTO pending SELECT card FROM card_trash WHERE batch=?",[key])?;
                ensure!(item["amount"].as_u64()==Some(n as u64),stale);
            }
            _=>bail!("Tipo de item inválido.")
        }
    }
    if erase { purge_cards(&tx)?; } else {tx.execute("DELETE FROM card_trash WHERE card IN pending",[])?;}
    let paths=rows(&tx,"SELECT path FROM purge_paths WHERE path<>'' AND NOT EXISTS
        (SELECT 1 FROM media_origins m WHERE m.source=purge_paths.path)",[])?;
    tx.execute_batch("DROP TABLE pending; DROP TABLE purge_paths;")?;
    event(&tx,"recycle",text(p,"op"),&json!({"amount":items.len()}))?;
    tx.commit()?;
    if erase {
        let mut library=std::collections::BTreeSet::new();
        let mut refs=c.prepare("SELECT 1 FROM cards WHERE word_audio=?1 UNION ALL SELECT 1 FROM examples WHERE voice=?1 OR image=?1
            UNION ALL SELECT 1 FROM works WHERE path=?1 OR cover=?1 OR subtitle=?1 UNION ALL SELECT 1 FROM narration WHERE path=?1
            UNION ALL SELECT 1 FROM anki_media WHERE path=?1 UNION ALL SELECT 1 FROM identifications WHERE cover=?1
            UNION ALL SELECT 1 FROM voice_variants WHERE original=?1 OR enhanced=?1
            UNION ALL SELECT 1 FROM example_source WHERE file=?1")?;
        for row in paths.as_array().into_iter().flatten(){
            let raw=text(row,"path");
            let path=Path::new(raw);
            if path.starts_with(root.join("Biblioteca")) {library.insert(path.to_owned());}
            else if !refs.exists([raw]).unwrap_or(true) {
                card_media::discard(root,path);
            }
        }
        library::managed::cleanup(c,library);
    }
    Ok(json!(true))
}
