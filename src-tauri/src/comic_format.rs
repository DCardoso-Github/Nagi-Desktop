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
                    e.attributes().flatten().find(|a| a.key.as_ref() == key)
                        .map(|a| a.value.into_owned()).unwrap_or_default()
                };
                match e.local_name().as_ref() {
                    "item" if attr("media-type").starts_with("image/") => {
                        let id = attr("id");
                        if !id.is_empty() { images.insert(id); }
                    }
                    "itemref" if attr("linear") != "no" => spine.push(attr("idref")),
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

// Inspect a small sample of reading-order pages. The cover by itself is
// never evidence that a book should be read in the comic reader.
fn sample(path: &Path) -> Result<(usize, usize, String, Option<String>)> {
    let mut archive=zip::ZipArchive::new(fs::File::open(path)?)?;
    let opf=archive.file_names().find(|s|s.to_ascii_lowercase().ends_with(".opf"))
        .context("Manifesto EPUB ausente.")?.to_owned();
    let mut xml=String::new();
    archive.by_name(&opf)?.take(4_000_000).read_to_string(&mut xml)?;
    let mut manifest=std::collections::HashMap::new();
    let mut order=Vec::new();
    let mut page_image=None;
    let mut reader=Reader::from_str(&xml);
    let base=tauri::Url::parse("https://local.invalid/")?.join(&opf)?;
    loop {
        match reader.read_event()? {
            Event::Start(e) | Event::Empty(e) => {
                let attr=|k:&str|e.attributes().flatten().find(|a|a.key.as_ref()==k)
                    .map(|a|a.value.into_owned()).unwrap_or_default();
                match e.local_name().as_ref() {
                    "item" => {
                        if let Ok(entry)=base.join(&attr("href")) {
                            let name=entry.path().trim_start_matches('/').to_string();
                            if attr("media-type").starts_with("image/") && !attr("properties").contains("cover-image") {
                                page_image.get_or_insert(name.clone());
                            }
                            manifest.insert(attr("id"),name);
                        }
                    }
                    "itemref" if attr("linear")!="no" => order.push(attr("idref")),
                    _=>()
                }
            }
            Event::Eof=>break,
            _=>()
        }
    }
    let mut prose=String::new();
    let mut images=0;
    for name in order.iter().filter_map(|id|manifest.get(id)).take(8) {
        let Ok(file)=archive.by_name(name) else {continue};
        if matches!(ext(Path::new(name)).as_str(),"png"|"jpg"|"jpeg"|"webp") {
            images+=1;
            continue;
        }
        let mut chapter=String::new();
        if file.take(512_000).read_to_string(&mut chapter).is_err() {continue}
        let mut reader=Reader::from_str(&chapter);
        let mut body=false;
        let mut drawn=false;
        loop {
            match reader.read_event() {
                Ok(Event::Start(e) | Event::Empty(e))=>match e.local_name().as_ref() {
                    "body"=>body=true,
                    "img"|"image" if body=>drawn=true,
                    _=>()
                },
                Ok(Event::Text(t)) if body && prose.len()<1600 => {
                    let decoded: &str = t.as_ref();
                    if !decoded.trim().is_empty(){
                        prose.extend(decoded.trim().chars().take(480));
                        prose.push(' ');
                    }
                },
                Ok(Event::Eof)|Err(_)=>break,
                _=>()
            }
        }
        if drawn {images+=1}
    }
    Ok((order.len(),images,prose,page_image))
}

pub(super) fn evidence(path:&Path)->Result<Value>{
    let comic=inspect(path).context("Não foi possível ler o EPUB. Confira o arquivo.")?;
    let (pages,images,prose,_)=sample(path)?;
    let letters=prose.chars().filter(|ch|ch.is_alphanumeric()).count();
    let uncertain=!comic && (letters<100 || (images>=3 && letters<240));
    Ok(json!({"comic":comic,"pages":pages,"images":images,"uncertain":uncertain,
        "reason":if comic {"Layout fixo ou sequência de imagens"}
            else if uncertain {"Pouco texto ou páginas ilustradas. Escolha o leitor."}
            else {"Texto corrido nas páginas do EPUB"}}))
}

pub(super) fn preview(raw:&str,digest:&str)->Result<Value>{
    use base64::{Engine,engine::general_purpose::STANDARD};
    let path=media::verify_file(raw,&["epub","cbz","zip"])?;
    ensure!(fingerprint(&path)?==digest,"A origem mudou. Analise novamente.");
    let mut archive=zip::ZipArchive::new(fs::File::open(&path)?)?;
    let (snippet, image)=if ext(&path)=="epub" {
        let (_,_,prose,image)=sample(&path)?;
        (prose.chars().take(320).collect::<String>(),image)
    }else{(String::new(),None)};
    let valid=|name:&str|matches!(ext(Path::new(name)).as_str(),"jpg"|"jpeg"|"png"|"webp");
    let name=image.filter(|name|valid(name)&&archive.index_for_name(name).is_some())
        .or_else(||archive.file_names().filter(|s|valid(s)).min().map(str::to_owned));
    let mut src=None;
    if let Some(name)=name {
        let mut bytes=Vec::new();
        archive.by_name(&name)?.take(6_000_001).read_to_end(&mut bytes)?;
        if bytes.len()<=6_000_000 {
            let mime=match ext(Path::new(&name)).as_str(){"png"=>"png","webp"=>"webp",_=>"jpeg"};
            src=Some(format!("data:image/{mime};base64,{}",STANDARD.encode(bytes)));
        }
    }
    Ok(json!({"text":snippet,"image":src}))
}

// Reuse the work id and keep progress, cards, corrections and the original
// file. Trashed books keep their trash flag. The queue skips them until
// the user explicitly restores the volume or imports the same file.
pub(super) fn repair(c: &mut Connection) -> Result<usize> {
    c.execute_batch("CREATE TABLE IF NOT EXISTS comic_checks(
        work TEXT PRIMARY KEY REFERENCES works(id) ON DELETE CASCADE, signature TEXT NOT NULL)")?;
    let candidates = rows(c,
        "SELECT w.id,w.path,f.signature FROM works w JOIN files f ON f.work=w.id
         WHERE w.kind='Novel' AND f.online=1 AND w.subtitle=''
         AND NOT EXISTS (SELECT 1 FROM library_decisions d WHERE d.work=w.id AND json_extract(d.plan,'$.readerChosen')=1)
         AND (lower(w.path) LIKE '%.zip' OR lower(w.path) LIKE '%.cbz' OR lower(w.path) LIKE '%.epub')
         AND NOT EXISTS (SELECT 1 FROM narration WHERE work=w.id)
         AND NOT EXISTS (SELECT 1 FROM chapter_sets WHERE book=w.id)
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
