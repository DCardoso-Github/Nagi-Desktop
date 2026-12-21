use super::*;
use base64::{Engine, engine::general_purpose::STANDARD};
use std::{
    collections::HashMap,
    io::{Read, Seek},
};
use zip::ZipArchive;
pub const SCHEMA:&str="
CREATE TABLE IF NOT EXISTS lex_art(
 id INTEGER PRIMARY KEY AUTOINCREMENT,dict TEXT NOT NULL,path TEXT NOT NULL,mime TEXT NOT NULL,bytes BLOB NOT NULL,
 UNIQUE(dict,path));
CREATE TABLE IF NOT EXISTS lex_figures(
 refid TEXT NOT NULL,art INTEGER NOT NULL,caption TEXT,small INTEGER NOT NULL,PRIMARY KEY(refid,art)) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS art_refs ON lex_figures(art);
";
fn mime(path: &str) -> Option<&'static str> {
    match path.rsplit_once('.')?.1.to_ascii_lowercase().as_str() {
        "png" => Some("image/png"),
        "jpg" | "jpeg" => Some("image/jpeg"),
        "gif" => Some("image/gif"),
        "webp" => Some("image/webp"),
        "svg" => Some("image/svg+xml"),
        "avif" => Some("image/avif"),
        "bmp" => Some("image/bmp"),
        _ => None,
    }
}
fn images<'a>(value: &'a Value, found: &mut Vec<&'a Value>) {
    match value {
        Value::Array(a) => {
            for node in a {
                images(node, found)
            }
        }
        Value::Object(o) => {
            if o.get("path").is_some_and(Value::is_string)
                && (value["tag"] == "img" || value["type"] == "image")
            {
                found.push(value)
            } else if let Some(child) = o.get("content") {
                images(child, found)
            }
        }
        _ => (),
    }
}
// A fully illustrated entry still needs a selectable row in the glossary.
pub fn image_label(items: &[Value], term: &str) -> Option<String> {
    if items.iter().any(|v| !dict::plain(v).trim().is_empty()) {
        return None;
    }
    let mut nodes = Vec::new();
    for item in items {
        images(item, &mut nodes);
    }
    let node = nodes.first()?;
    Some(
        ["alt", "title", "description"]
            .iter()
            .map(|key| text(node, key).trim())
            .find(|v| !v.is_empty())
            .unwrap_or(term)
            .to_owned(),
    )
}
// Never unpack paths from the ZIP. Resolve references only inside this
// dictionary and serve bytes lazily as images, never as inline markup.
pub fn index<R: Read + Seek>(
    c: &Connection,
    z: &mut ZipArchive<R>,
    title: &str,
    rev: &str,
) -> Result<Value> {
    c.execute(
        "DELETE FROM lex_figures WHERE art IN (SELECT id FROM lex_art WHERE dict=?)",
        [title],
    )?;
    c.execute("DELETE FROM lex_art WHERE dict=?", [title])?;
    let mut arts = HashMap::new();
    let mut banks = vec![];
    let mut bytes = 0u64;
    let mut insert = c.prepare("INSERT INTO lex_art(dict,path,mime,bytes) VALUES(?,?,?,?)")?;
    let mut links = c.prepare("INSERT OR IGNORE INTO lex_figures VALUES(?,?,?,?)")?;
    for i in 0..z.len() {
        let file = z.by_index(i)?;
        let path = file.name().to_owned();
        if path.starts_with("term_bank_") && path.ends_with(".json") {
            banks.push(path);
            continue;
        }
        let Some(kind) = mime(&path) else { continue };
        if file.is_dir() || file.size() == 0 {
            continue;
        }
        ensure!(file.size() <= 24_000_000, "Imagem muito grande em {title}");
        let mut data = vec![];
        file.take(24_000_001).read_to_end(&mut data)?;
        bytes += data.len() as u64;
        ensure!(
            data.len() <= 24_000_000 && bytes <= 1_500_000_000,
            "Limite de imagens excedido em {title}"
        );
        insert.execute(params![title, path, kind, data])?;
        arts.insert(path, c.last_insert_rowid());
    }
    let mut count = 0;
    let mut missing = 0;
    if !arts.is_empty() {
        for name in banks {
            let mut data = vec![];
            z.by_name(&name)?.take(160_000_001).read_to_end(&mut data)?;
            ensure!(data.len() <= 160_000_000, "Banco grande demais: {name}");
            let raw: Vec<&serde_json::value::RawValue> = serde_json::from_slice(&data)?;
            for (i, raw) in raw.iter().enumerate() {
                if !raw.get().contains("\"path\"") {
                    continue;
                }
                let row: Value = serde_json::from_str(raw.get())?;
                let Some(items) = row[5].as_array() else {
                    continue;
                };
                if row[2] == "forms" {
                    continue;
                }
                let mut refs = vec![];
                let mut current = None;
                for (k, item) in items.iter().enumerate() {
                    if !dict::plain(item).trim().is_empty() {
                        current = Some(k)
                    }
                    let mut nodes = vec![];
                    images(item, &mut nodes);
                    for node in nodes {
                        refs.push((current, node))
                    }
                }
                // An image-only sibling belongs to the nearest preceding
                // textual glossary item, or the first text if art comes first.
                let first = items
                    .iter()
                    .position(|v| !dict::plain(v).trim().is_empty())
                    .unwrap_or(0);
                for (key, node) in refs {
                    let name_in_zip = text(node, "path");
                    let path = name_in_zip.trim_start_matches("./");
                    let Some(id) = arts.get(name_in_zip).or_else(|| arts.get(path)) else {
                        missing += 1;
                        continue;
                    };
                    let cap = node["alt"]
                        .as_str()
                        .or_else(|| node["title"].as_str())
                        .unwrap_or("");
                    let small = (node["sizeUnits"] == "em"
                        && node["height"].as_f64().is_some_and(|v| v <= 2.0))
                        || path.contains("gaiji/")
                        || path.ends_with(".svg");
                    let reference = format!("{title}|{rev}|{name}|{i}|{}", key.unwrap_or(first));
                    count += links.execute(params![reference, id, cap, small])?;
                }
            }
        }
    }
    Ok(
        json!({"title":title,"images":arts.len(),"references":count,"missing":missing,"bytes":bytes}),
    )
}
pub fn supplement(root: &Path, path: &Path) -> Result<Value> {
    let mut c = dict::db(root)?;
    let mut z = ZipArchive::new(std::fs::File::open(path)?)?;
    let info: Value = serde_json::from_reader(z.by_name("index.json")?.take(1_000_000))?;
    let title = required(&info, "title")?;
    let rev = info["revision"].as_str().unwrap_or("0");
    let tx = c.transaction()?;
    ensure!(
        tx.prepare("SELECT 1 FROM packages WHERE title=? AND revision=?")?
            .exists(params![title, rev])?,
        "Revisão diferente para {title}"
    );
    let stats = index(&tx, &mut z, title, rev)?;
    tx.commit()?;
    Ok(stats)
}
pub fn get(c: &Connection, id: i64) -> Result<Value> {
    let (mime,bytes):(String,Vec<u8>)=c.query_row("SELECT a.mime,a.bytes FROM lex_art a LEFT JOIN preferences p ON p.title=a.dict WHERE a.id=? AND COALESCE(p.enabled,1)=1",[id],|r|Ok((r.get(0)?,r.get(1)?)))?;
    Ok(json!(format!(
        "data:{mime};base64,{}",
        STANDARD.encode(bytes)
    )))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::{Cursor, Write};
    use zip::{ZipWriter, write::SimpleFileOptions};

    #[test]
    fn inline_and_separate_art_survive_reimport_and_respect_activation() -> Result<()> {
        let db = Connection::open_in_memory()?;
        db.execute_batch(SCHEMA)?;
        db.execute_batch("CREATE TABLE preferences(title TEXT,enabled INTEGER);")?;
        let row = json!(["食", "しょく", "", "", 0, [
            {"type":"structured-content","content":[{"tag":"img","path":"./a.png","alt":"food"},"食物"]},
            "月食", {"type":"image","path":"b.webp"}, "別の意味"
        ]]);
        let mut zip = ZipWriter::new(Cursor::new(Vec::new()));
        zip.start_file("term_bank_1.json", SimpleFileOptions::default())?;
        zip.write_all(json!([row]).to_string().as_bytes())?;
        for path in ["a.png", "b.webp"] {
            zip.start_file(path, SimpleFileOptions::default())?;
            zip.write_all(b"fig")?;
        }
        let mut archive = ZipArchive::new(zip.finish()?)?;
        for _ in 0..2 {
            let stats = index(&db, &mut archive, "A", "v")?;
            assert_eq!(stats["references"], 2);
            assert_eq!(stats["missing"], 0);
        }
        let links = rows(
            &db,
            "SELECT refid,path,caption,art FROM lex_figures JOIN lex_art ON art=id ORDER BY refid",
            [],
        )?;
        assert_eq!(links.as_array().unwrap().len(), 2);
        assert_eq!(links[0]["caption"], "food");
        assert_eq!(links[1]["path"], "b.webp");
        assert_eq!(links[1]["refid"], "A|v|term_bank_1.json|0|1");
        let id = links[1]["art"].as_i64().unwrap();
        assert_eq!(get(&db, id)?, "data:image/webp;base64,Zmln");
        db.execute("INSERT INTO preferences VALUES ('A',0)", [])?;
        assert!(get(&db, id).is_err());
        assert_eq!(
            image_label(
                &[json!({"type":"image","path":"b.webp","title":"図"})],
                "食"
            )
            .as_deref(),
            Some("図")
        );
        Ok(())
    }
}
