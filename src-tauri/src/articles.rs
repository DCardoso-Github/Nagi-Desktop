//! Preserve the original Yomitan rows independently from the search projection.
//! One atomic index per dictionary revision. Existing notes and SRS ids stay intact.
use super::*;
use rusqlite::OpenFlags;
use sha2::{Digest, Sha256};
use std::{fs, io::Read};

pub(super) fn dest(root: &Path, title: &str, rev: &str) -> PathBuf {
    let h = Sha256::digest(format!("{title}\0{rev}").as_bytes());
    root.join("articles").join(format!("{h:x}.sqlite"))
}
pub fn index(root: &Path, path: &Path, refresh: bool) -> Result<usize> {
    let mut zip = zip::ZipArchive::new(fs::File::open(path)?)?;
    let meta: Value = serde_json::from_reader(zip.by_name("index.json")?.take(1_000_000))?;
    let title = required(&meta, "title")?;
    let rev = meta["revision"].as_str().unwrap_or("0");
    let mut banks: Vec<_> = zip
        .file_names()
        .filter(|n| {
            (n.starts_with("term_bank_") || n.starts_with("kanji_bank_")) && n.ends_with(".json")
        })
        .map(String::from)
        .collect();
    if banks.is_empty() {
        return Ok(0);
    }
    banks.sort_by_key(|n| {
        n.split('_')
            .nth(2)
            .unwrap_or("")
            .trim_end_matches(".json")
            .parse::<u64>()
            .unwrap_or(0)
    });
    let out = dest(root, title, rev);
    if !refresh && out.is_file() {
        return Ok(0);
    }
    fs::create_dir_all(root.join("articles"))?;
    let tmp = out.with_extension(format!("{}.tmp", uuid::Uuid::new_v4()));
    let result = (|| -> Result<usize> {
        let mut db = Connection::open(&tmp)?;
        db.execute_batch("PRAGMA journal_mode=OFF;PRAGMA synchronous=OFF;PRAGMA cache_size=-48000; CREATE TABLE original(term TEXT,reading TEXT,kind INTEGER,body BLOB);")?;
        let tx = db.transaction()?;
        let mut encoder = zstd::bulk::Compressor::new(2)?;
        let mut add = tx.prepare("INSERT INTO original VALUES(?,?,?,?)")?;
        let mut count = 0;
        for bank in banks {
            let mut f = zip.by_name(&bank)?;
            ensure!(f.size() <= 160_000_000, "Banco grande demais");
            let mut bytes = vec![];
            (&mut f).take(160_000_001).read_to_end(&mut bytes)?;
            ensure!(bytes.len() <= 160_000_000, "Banco grande demais");
            let records: Vec<&serde_json::value::RawValue> = serde_json::from_slice(&bytes)?;
            let kanji = bank.starts_with("kanji_");
            let mut repaired = std::collections::HashSet::new();
            for raw in records {
                let fixed = if kanji && serde_json::from_str::<Value>(raw.get()).is_err() {
                    let Some(fix) = dict::restore_kanji(raw.get()) else {
                        continue;
                    };
                    if !repaired.insert(fix.clone()) {
                        continue;
                    }
                    Some(fix)
                } else {
                    None
                };
                let original = fixed.as_deref().unwrap_or_else(|| raw.get());
                let row: Vec<&serde_json::value::RawValue> = serde_json::from_str(original)?;
                let Some(term) = row
                    .first()
                    .and_then(|s| serde_json::from_str::<String>(s.get()).ok())
                else {
                    continue;
                };
                let mut reading = String::new();
                if !kanji {
                    reading = row
                        .get(1)
                        .and_then(|s| serde_json::from_str(s.get()).ok())
                        .unwrap_or_default();
                    if reading.is_empty() {
                        reading = term.clone()
                    }
                }
                let data = encoder.compress(original.as_bytes())?;
                add.execute(params![term, reading, kanji, data])?;
                count += 1;
            }
        }
        drop(add);
        tx.execute_batch("CREATE INDEX headword ON original(term,reading,kind)")?;
        tx.commit()?;
        drop(db);
        fs::rename(&tmp, &out)?;
        Ok(count)
    })();
    if result.is_err() {
        let _ = fs::remove_file(tmp);
    }
    result
}
pub fn read(root: &Path, p: &Value) -> Result<Value> {
    let title = required(p, "source")?;
    let term = required(p, "term")?;
    let kanji = text(p, "kind") == "kanji";
    let reading = if kanji { "" } else { required(p, "reading")? };
    let c = dict::db(root)?;
    let rev:String=c.query_row("SELECT revision FROM packages d LEFT JOIN preferences p ON d.title=p.title WHERE d.title=? AND coalesce(p.enabled,1)=1",[title],|r|r.get(0))?;
    let path = dest(root, title, &rev);
    if !path.exists() {
        return Ok(Value::Null);
    }
    let db = Connection::open_with_flags(path, OpenFlags::SQLITE_OPEN_READ_ONLY)?;
    let mut stmt = db.prepare(
        "SELECT body FROM original WHERE term=? AND reading=? AND kind=? ORDER BY rowid",
    )?;
    let mut found = stmt.query(params![term, reading, kanji])?;
    let mut entries = vec![];
    let mut art = json!({});
    let mut get = c.prepare("SELECT id FROM lex_art WHERE dict=? AND path=?")?;
    fn collect(
        v: &Value,
        art: &mut Value,
        title: &str,
        get: &mut rusqlite::Statement,
    ) -> Result<()> {
        if let Some(items) = v.as_array() {
            for it in items {
                collect(it, art, title, get)?
            }
        }
        if v.is_object() {
            if let Some(name) = v["path"].as_str() {
                if let Ok(id) = get.query_row(params![title, name.trim_start_matches("./")], |r| {
                    r.get::<_, i64>(0)
                }) {
                    art[name] = json!(id)
                }
            }
            if let Some(child) = v.get("content") {
                collect(child, art, title, get)?;
            }
        }
        Ok(())
    }
    while let Some(row) = found.next()? {
        let bytes: Vec<u8> = row.get(0)?;
        let bytes = zstd::stream::decode_all(bytes.as_slice())?;
        let Ok(record) = serde_json::from_slice::<Value>(&bytes) else {
            continue;
        };
        collect(&record, &mut art, title, &mut get)?;
        entries.push(record)
    }
    Ok(json!({"records":entries,"art":art}))
}
