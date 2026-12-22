use super::*;
use quick_xml::{Reader, events::Event};

// Some Japanese stores package a comic twice (standard and interactive).
// The standard spine can point straight to images without rendition:layout.
fn image_spine(xml: &str) -> Result<bool> {
    let mut images = BTreeSet::new();
    let mut spine = Vec::new();
    let mut reader = Reader::from_str(xml);
    loop {
        match reader.read_event()? {
            Event::Start(e) | Event::Empty(e) => {
                let attr = |key: &str| {
                    e.attributes().flatten().find(|a| a.key.as_ref() == key.as_bytes())
                        .map(|a| a.value.into_owned()).unwrap_or_default()
                };
                match e.local_name().as_ref() {
                    b"item" if attr("media-type").starts_with(b"image/") => {
                        let id = attr("id");
                        if !id.is_empty() { images.insert(id); }
                    }
                    b"itemref" if attr("linear") != b"no" => spine.push(attr("idref")),
                    _ => (),
                }
            }
            Event::Eof => break,
            _ => (),
        }
    }
    Ok(spine.len() >= 2 && spine.iter().all(|id| images.contains(id)))
}

fn inspect(path: &Path) -> Result<bool> {
    let mut z = zip::ZipArchive::new(fs::File::open(path)?)?;
    let mut names: Vec<String> = z.file_names()
        .filter(|name| name.to_ascii_lowercase().ends_with(".opf"))
        .take(8).map(str::to_owned).collect();
    names.sort_by_key(|name| !name.to_ascii_lowercase().ends_with("standard.opf"));
    for name in names {
        let mut xml = String::new();
        let mut file = z.by_name(&name)?;
        if file.size() > 4_000_000 || file.read_to_string(&mut xml).is_err() { continue; }
        let lower = xml.to_ascii_lowercase();
        if lower.matches("image/").count() >= 2 &&
            (lower.contains("pre-paginated") || lower.contains("omf:version") ||
             lower.contains("openmangaformat.org/schema") || image_spine(&xml).unwrap_or(false)) {
            return Ok(true);
        }
    }
    Ok(false)
}

pub(super) fn comic_epub(path: &Path) -> bool {
    ext(path) == "epub" && inspect(path).unwrap_or(false)
}

// Reuse the work id and keep progress, cards, corrections and the original
// file. Only unambiguous, unpaired image books can enter the OCR queue.
pub(super) fn repair(c: &mut Connection) -> Result<usize> {
    c.execute_batch("CREATE TABLE IF NOT EXISTS comic_checks(
        work TEXT PRIMARY KEY REFERENCES works(id) ON DELETE CASCADE, signature TEXT NOT NULL)")?;
    let candidates = rows(c,
        "SELECT w.id,w.path,f.signature FROM works w JOIN files f ON f.work=w.id
         WHERE w.kind='Novel' AND f.online=1 AND w.subtitle=''
         AND (lower(w.path) LIKE '%.zip' OR lower(w.path) LIKE '%.cbz' OR lower(w.path) LIKE '%.epub')
         AND NOT EXISTS (SELECT 1 FROM narration WHERE work=w.id)
         AND NOT EXISTS (SELECT 1 FROM chapter_sets WHERE book=w.id)
         AND NOT EXISTS (SELECT 1 FROM settings WHERE key='trash:'||w.id)
         AND NOT EXISTS (SELECT 1 FROM comic_checks WHERE work=w.id AND signature=f.signature)", [])?;
    let mut count = 0;
    for row in candidates.as_array().into_iter().flatten() {
        let key = text(row, "id");
        let path = Path::new(text(row, "path"));
        let Ok(comic) = inspect(path) else { continue };
        let tx = c.transaction_with_behavior(TransactionBehavior::Immediate)?;
        if !comic {
            tx.execute("INSERT OR REPLACE INTO comic_checks(work,signature) VALUES(?,?)",
                       params![key,text(row,"signature")])?;
            tx.commit()?;
            continue;
        }
        if tx.execute("UPDATE works SET kind='Mangá' WHERE id=? AND kind='Novel' AND path=?
            AND NOT EXISTS (SELECT 1 FROM narration WHERE work=works.id)
            AND NOT EXISTS (SELECT 1 FROM chapter_sets WHERE book=works.id)",
            params![key,text(row,"path")])? == 0 { continue; }
        // Other volumes in the same directory may actually be novels.
        let old: Option<(String,String)> = tx.query_row(
            "SELECT e.series,e.location FROM parts p JOIN editions e ON p.edition=e.id
             WHERE p.work=? AND e.kind='Novel'", [key], |r| Ok((r.get(0)?,r.get(1)?))).optional()?;
        if let Some((series, location)) = old {
            let edition: Option<String> = tx.query_row(
                "SELECT id FROM editions WHERE location=? AND kind='Mangá'", [&location], |r| r.get(0)).optional()?;
            let edition = if let Some(ed) = edition { ed } else {
                let ed = id();
                tx.execute("INSERT INTO editions VALUES(?,?,'Mangá',?,'Mangá')", params![ed,series,location])?;
                ed
            };
            tx.execute("UPDATE parts SET edition=? WHERE work=?", params![edition,key])?;
        }
        tx.execute("DELETE FROM identifications WHERE work=? AND state NOT IN ('manual','ignored')", [key])?;
        tx.execute("UPDATE identifications SET local=json_set(local,'$.kind','Mangá'), suggestions='[]'
                    WHERE work=? AND json_valid(local)", [key])?;
        tx.execute("INSERT OR IGNORE INTO jobs(work) VALUES(?)", [key])?;
        refresh(&tx,key)?;
        tx.commit()?;
        count += 1;
    }
    Ok(count)
}
