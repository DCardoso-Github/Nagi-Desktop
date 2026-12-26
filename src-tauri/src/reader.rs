use super::*;
use rusqlite::{OptionalExtension,TransactionBehavior};

// One writer per work. The opaque session id changes only when a new reader
// opens. Source changes and out-of-order saves must not overwrite the bookmark.
pub const SCHEMA: &str = "
    CREATE TABLE IF NOT EXISTS reader_checkpoint(
        work TEXT PRIMARY KEY REFERENCES works(id) ON DELETE CASCADE,
        owner TEXT NOT NULL, sequence INTEGER NOT NULL, digest TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS cards_by_term ON cards(term);";

pub fn begin(c: &mut Connection, p: &Value) -> Result<Value> {
    let key = required(p, "work")?;
    let owner = required(p, "session")?;
    let tx = c.transaction_with_behavior(TransactionBehavior::Immediate)?;
    let works = rows(&tx,
        "SELECT w.*,(SELECT json_extract(value,'$.id') FROM settings WHERE key='v2gen:'||w.id) generation,l.plan partPlan,pt.number part,f.digest fileRevision,j.revision processingRevision,
         CASE WHEN w.kind='Vídeo' THEN i.local END identity,
         CASE WHEN w.kind='Vídeo' THEN COALESCE(CASE WHEN i.state='manual' THEN i.result END, a.metadata, i.result) END metadata
         FROM works w LEFT JOIN library_decisions l ON l.work=w.id
         LEFT JOIN parts pt ON pt.work=w.id LEFT JOIN files f ON f.work=w.id
         LEFT JOIN jobs j ON j.work=w.id
         LEFT JOIN catalog a ON a.work=w.id LEFT JOIN identifications i ON i.work=w.id
         WHERE w.id=? AND w.kind!='Estudo'
         AND NOT EXISTS (SELECT 1 FROM settings WHERE key='trash:'||w.id)", [key])?;
    ensure!(works[0].is_object(), "Obra indisponível nesta coleção.");
    tx.execute("INSERT INTO reader_checkpoint(work,owner,sequence,digest) VALUES(?,?,0,?)
        ON CONFLICT(work) DO UPDATE SET owner=excluded.owner,sequence=0,digest=excluded.digest
        WHERE reader_checkpoint.owner<>excluded.owner",
        params![key,owner,text(&works[0],"fileRevision")])?;

    let mut works=works;
    if let Some(resume) = tx.query_row(
        "SELECT json_extract(value,'$.resume.playback') FROM settings
         WHERE key GLOB 'v02:*' AND json_extract(value,'$.work')=?1
         AND coalesce(json_extract(value,'$.gen'),'')=?2
         AND json_type(value,'$.resume')='object'
         ORDER BY json_extract(value,'$.at') DESC, key DESC LIMIT 1",
        params![key,text(&works[0],"generation")],|row|row.get::<_, Option<String>>(0)
    ).optional()?.flatten(){
        works[0]["playback"]=serde_json::from_str(&resume)?;
    }
    tx.commit()?;
    Ok(json!({"works":works,"settings":[]}))
}

pub fn advance(c: &Connection, p: &Value) -> Result<bool> {
    let sequence = p["readerSequence"].as_i64().context("Sequência inválida")?;
    let position = p["position"].as_f64().context("Posição ausente")?;
    ensure!(position.is_finite() && position >= 0., "Posição inválida");
    let changed = c.execute(
        "UPDATE reader_checkpoint SET sequence=?1
         WHERE work=?2 AND owner=?3 AND sequence<?1
           AND NOT EXISTS (SELECT 1 FROM settings WHERE key='trash:'||?2)
           AND digest=coalesce((SELECT digest FROM files WHERE work=?2),'')",
        params![sequence,required(p,"work")?,required(p,"id")?])?;
    Ok(changed == 1)
}

// Resolve only the forms returned by the dictionary. Passage text and media
// from other works stay out of this window, even when a term is shared.
pub fn terms(c: &Connection, p: &Value) -> Result<Value> {
    let work = required(p, "work")?;
    let terms = p["terms"].as_array().context("Termos ausentes")?;
    ensure!(terms.iter().all(Value::is_string), "Termos inválidos");
    let keys = p["terms"].to_string();
    let tx = c.unchecked_transaction()?;
    let cards = rows(&tx, "SELECT * FROM cards WHERE term IN (SELECT value FROM json_each(?))
        AND id NOT IN (SELECT card FROM card_trash) ORDER BY created DESC", [&keys])?;
    let examples = rows(&tx, "SELECT e.id,e.card,e.work,e.sentence,e.target,e.offset16,e.pos FROM examples e
        JOIN cards c ON c.id=e.card WHERE e.work=?1 AND c.term IN (SELECT value FROM json_each(?2))
        AND c.id NOT IN (SELECT card FROM card_trash)", params![work,keys])?;
    let decks = rows(&tx, "SELECT DISTINCT deck FROM cards WHERE id NOT IN (SELECT card FROM card_trash)
        UNION SELECT substr(key,12) deck FROM settings WHERE key LIKE 'learn:deck:%'", [])?;
    tx.commit()?;
    Ok(json!({"cards":cards,"examples":examples,"decks":decks}))
}

pub fn study_index(c: &Connection) -> Result<Value> {
    rows(c,"SELECT kind,term,reading,mastery,reps,stability,due FROM cards
            WHERE id NOT IN (SELECT card FROM card_trash)", [])
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn independent_readers_cannot_rewind_or_leak_collection() -> Result<()> {
        let root = home_tests::fixture(3, 5, 10)?;
        {
            let mut a = data::open(&root)?;
            let mut b = data::open(&root)?;
            a.execute("UPDATE works SET kind='Vídeo' WHERE id='w2'", [])?;
            a.execute("UPDATE cards SET term='変化' WHERE id='c2'", [])?;
            let state = begin(&mut a, &json!({"work":"w1","session":"first"}))?;
            assert_eq!(state["works"].as_array().unwrap().len(), 1);
            for key in ["cards","examples","reviews","sessions"] {
                assert!(state.get(key).is_none());
            }
            let terms = terms(&a, &json!({"work":"w1","terms":["変化"]}))?;
            assert_eq!(terms["cards"].as_array().unwrap().len(), 1);
            assert_eq!(terms["cards"][0]["id"], "c2");
            let save = |key:&str, owner:&str, seq:u32, pos:f64| json!({
                "work":key,"id":owner,"readerSequence":seq,"position":pos,"seconds":10});
            begin(&mut b, &json!({"work":"w2","session":"other"}))?;
            data::session(&mut b,&save("w2","other",1,736.))?;
            data::session(&mut a,&save("w1","first",2,41.))?;
            data::session(&mut b,&save("w1","first",1,23.))?;
            let next = begin(&mut b,&json!({"work":"w1","session":"next"}))?;
            assert_eq!(next["works"][0]["position"], 41.);
            data::session(&mut a,&save("w1","first",3,90.))?;
            assert!(data::session(&mut b,&save("w1","next",1,-1.)).is_err());
            b.execute("INSERT INTO settings(key,value) VALUES('trash:w1','1')", [])?;
            data::session(&mut a,&save("w1","next",1,88.))?;
            assert!(begin(&mut a,&json!({"work":"w1","session":"late"})).is_err());
        }
        {
            let db = data::open(&root)?;
            let positions = rows(&db,"SELECT position FROM works ORDER BY id",[])?;
            assert_eq!(positions[0]["position"], 41.);
            assert_eq!(positions[1]["position"], 736.);
        }
        std::fs::remove_dir_all(root)?;
        Ok(())
    }
}
