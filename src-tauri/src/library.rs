use super::*;
use rusqlite::{OptionalExtension, TransactionBehavior};
use sha2::{Digest, Sha256};
use std::{collections::BTreeSet, fs, io::Read, time::UNIX_EPOCH};
use uuid::Uuid;
#[path = "chapters.rs"]
pub mod chapters;
#[path = "managed.rs"]
pub mod managed;
#[path = "workshop.rs"]
mod workshop;
fn id() -> String {
    Uuid::new_v4().to_string()
}
fn ext(p: &Path) -> String {
    p.extension()
        .unwrap_or_default()
        .to_string_lossy()
        .to_lowercase()
}
fn stem(p: &Path) -> String {
    p.file_stem()
        .unwrap_or_default()
        .to_string_lossy()
        .into_owned()
}
// A fixed-layout comic is an EPUB too. Check the small OPF, not the entire set of pages.
#[path = "comic_format.rs"]
mod comic_format;
#[path = "library_plan.rs"]
mod plan;
use comic_format::comic_epub;

fn kind(p: &Path) -> Option<&'static str> {
    Some(match ext(p).as_str() {
        "mkv" | "mp4" | "webm" => "Vídeo",
        "epub" | "txt" => "Novel",
        "jpg" | "jpeg" | "png" | "webp" | "cbz" | "zip" | "pdf" => "Mangá",
        x if study::AUDIO.contains(&x) => "Escuta",
        _ => return None,
    })
}
pub(super) fn signature(p: &Path) -> Result<String> {
    let m = fs::metadata(p)?;
    Ok(format!(
        "{}:{}",
        m.len(),
        m.modified()?.duration_since(UNIX_EPOCH)?.as_nanos()
    ))
}
pub(crate) fn fingerprint(p: &Path) -> Result<String> {
    let mut o = fs::OpenOptions::new();
    o.read(true);
    #[cfg(windows)]
    {
        use std::os::windows::fs::OpenOptionsExt;
        o.share_mode(1);
    }
    let mut file = o.open(p).context("Arquivo em uso ou ocupado")?;
    ensure!(file.metadata()?.len() > 0, "Aguardando dados do arquivo");
    let mut hash = Sha256::new();
    let mut buf = vec![0; 1024 * 1024];
    loop {
        let n = file.read(&mut buf)?;
        if n == 0 {
            break;
        }
        hash.update(&buf[..n]);
    }
    Ok(format!("{:x}", hash.finalize()))
}
fn normalized_stem(path: &Path) -> String {
    stem(path).chars().map(|ch| match ch {
        '０'..='９' => (b'0' + (ch as u32 - '０' as u32) as u8) as char,
        '（' => '(',
        '）' => ')',
        _ => ch,
    }).collect()
}

fn book_number(path: &Path) -> Option<i32> {
    let name = normalized_stem(path);
    let mut name = name.trim_end();
    while let Some((prefix,_)) = name.strip_suffix(']').and_then(|v|v.rsplit_once('[')) {
        name = prefix.trim_end();
    }
    let (title, number) = name.strip_suffix(')')?.rsplit_once('(')?;
    let digits = number.trim();
    if title.trim().is_empty() || digits.len() > 3 || !digits.bytes().all(|x|x.is_ascii_digit()) {
        return None;
    }
    digits.parse().ok()
}

// Repair from the recorded source, never from a "(2)" added during a filename collision.
fn recover_volumes(c: &mut Connection) -> Result<usize> {
    let tx = c.transaction_with_behavior(TransactionBehavior::Immediate)?;
    let books = rows(&tx, "SELECT p.work,m.source FROM parts p JOIN works w ON p.work=w.id
        JOIN media_origins m ON m.work=p.work WHERE p.number IS NULL AND NOT EXISTS(SELECT 1 FROM library_decisions WHERE work=w.id) AND w.kind IN ('Mangá','Novel')", [])?;
    let mut count = 0;
    for row in books.as_array().into_iter().flatten() {
        let Some(n) = book_number(Path::new(text(row, "source"))) else {continue};
        let id = required(row, "work")?;
        count += tx.execute("UPDATE parts SET number=? WHERE work=? AND number IS NULL",params![n,id])?;
        tx.execute("UPDATE identifications SET local=json_set(local,'$.volume',?1)
            WHERE work=?2 AND json_valid(local) AND json_extract(local,'$.volume') IS NULL
            AND json_extract(local,'$.chapter') IS NULL",params![n,id])?;
    }
    tx.commit()?;
    Ok(count)
}

fn assign(c: &Connection, work: &str, path: &Path, k: &str) -> Result<()> {
    let folder = path.parent().unwrap_or(path);
    let location = folder.to_string_lossy();
    let name = folder.file_name().unwrap_or_default().to_string_lossy();
    let season = ["season", "temporada", "vol.", "edição", "シーズン"]
        .iter()
        .any(|x| name.to_lowercase().starts_with(x))
        || (name.to_lowercase().starts_with('s') && name[1..].parse::<u32>().is_ok());
    let title = if season {
        folder
            .parent()
            .and_then(|p| p.file_name())
            .unwrap_or_default()
            .to_string_lossy()
    } else {
        name.clone()
    };
    let ed = c
        .query_row(
            "SELECT id FROM editions WHERE location=? AND kind=?",
            params![location, k],
            |r| r.get::<_, String>(0),
        )
        .optional()?;
    let ed = if let Some(ed) = ed {
        ed
    } else {
        let series=if season {c.query_row("SELECT s.id FROM series s JOIN editions e ON e.series=s.id WHERE s.name=? AND e.kind=? AND e.location LIKE ? LIMIT 1",params![title,k,format!("{}{}%",folder.parent().unwrap_or(folder).display(),std::path::MAIN_SEPARATOR)],|r|r.get::<_,String>(0)).optional()?}else{None}.unwrap_or_else(id);
        c.execute(
            "INSERT OR IGNORE INTO series VALUES(?,?)",
            params![series, title],
        )?;
        let ed = id();
        c.execute(
            "INSERT INTO editions VALUES(?,?,?,?,?)",
            params![
                ed,
                series,
                if season { name.as_ref() } else { k },
                location,
                k
            ],
        )?;
        ed
    };
    let cleaned = normalized_stem(path);
    let volume = if matches!(k, "Novel" | "Mangá") { book_number(path) } else { None };
    let num = volume.or_else(||cleaned
        .trim_end()
        .trim_end_matches(']')
        .rsplit_once('[')
        .filter(|(_, tag)| tag.ends_with('p') || tag.contains("x26") || tag.len() == 8)
        .map(|(name, _)| name)
        .unwrap_or(&cleaned)
        .split(|x: char| !x.is_ascii_digit())
        .rev()
        .find(|x| !x.is_empty())
        .filter(|x| x.len() <= 3 && !matches!(*x, "480" | "720"))
        .and_then(|x| x.parse::<i32>().ok()));
    c.execute(
        "INSERT OR IGNORE INTO parts VALUES(?,?,?)",
        params![work, ed, num],
    )?;
    Ok(())
}
fn register(
    c: &Connection,
    work: &str,
    path: &Path,
    k: &str,
    digest: &str,
    sig: &str,
    pinned: bool,
) -> Result<()> {
    assign(c, work, path, k)?;
    c.execute(
        "INSERT INTO files(id,work,digest,signature,pinned) VALUES(?,?,?,?,?)",
        params![id(), work, digest, sig, pinned],
    )?;
    c.execute("INSERT INTO jobs(work) VALUES(?)", [work])?;
    Ok(())
}
pub fn migrate(c: &Connection) -> Result<()> {
    for w in rows(
        c,
        "SELECT id,path,kind,subtitle FROM works WHERE path<>''",
        [],
    )?
    .as_array()
    .unwrap()
    {
        register(
            c,
            text(w, "id"),
            Path::new(text(w, "path")),
            text(w, "kind"),
            "",
            "",
            !text(w, "subtitle").is_empty() || study::attachment(c, text(w, "id"))?.is_some(),
        )?;
    }
    Ok(())
}
fn jp(s: &str) -> bool {
    matches!(
        s.to_lowercase().as_str(),
        "ja" | "jpn" | "jp" | "japanese" | "日本語"
    )
}
pub fn japanese(streams: &Value, k: &str) -> Option<usize> {
    streams
        .as_array()?
        .iter()
        .filter(|s| text(s, "codec_type") == k)
        .position(|s| {
            jp(text(&s["tags"], "language")) || text(&s["tags"], "title").contains("日本語")
        })
}
fn sidecars(dir: &Path) -> Vec<PathBuf> {
    fs::read_dir(dir)
        .into_iter()
        .flatten()
        .flatten()
        .map(|f| f.path())
        .filter(|p| {
            let suffix = ext(p);
            (matches!(suffix.as_str(), "srt" | "ass" | "vtt" | "mokuro")
                || study::AUDIO.contains(&suffix.as_str()))
                && p.is_file()
        })
        .collect()
}
fn subtitle_options(path: &Path) -> Value {
    let base = stem(path).to_lowercase();
    let mut choices: Vec<_> = sidecars(path.parent().unwrap_or(Path::new(""))).into_iter()
        .filter(|p| matches!(ext(p).as_str(), "srt" | "ass" | "vtt"))
        .filter_map(|p| subtitle_rank(&base, &stem(&p).to_lowercase()).map(|rank| (rank,p)))
        .collect();
    choices.sort();
    if choices.len()<2 { return Value::Null; }
    json!(choices.iter().map(|(_,p)| json!({"path":p,"signature":signature(p).ok()})).collect::<Vec<_>>())
}
fn companion(path: &Path, k: &str) -> Option<PathBuf> {
    best_side(path, k, &sidecars(path.parent()?))
}
// Compare only siblings. Preserve episode and season digits, including [01].
fn subtitle_rank(base: &str, name: &str) -> Option<u8> {
    use std::sync::LazyLock;
    static LANGUAGE: LazyLock<regex::Regex> = LazyLock::new(|| regex::Regex::new(
        r"(?:^|[ ._\-\[(【]+)(?:ja|jp|jpn|japanese|日本語)(?:[ ._\-\])】]*(?:cc|sdh|forced|full|default|字幕))*[ ._\-\])】]*$").unwrap());
    static TAG: LazyLock<regex::Regex> = LazyLock::new(|| regex::Regex::new(
        r"\[(?:\d{3,4}p|[a-f0-9]{8}|(?:web|bd|bluray|x26[45]|hevc|av1)[^\]]*)\]").unwrap());
    static NUMBER: LazyLock<regex::Regex> = LazyLock::new(|| regex::Regex::new(r"[0-9]+").unwrap());
    fn key(value: &str) -> String {
        let clean: String = value.chars().map(|c| match c {
            '！'..='～' => char::from_u32(c as u32 - 0xfee0).unwrap().to_ascii_lowercase(),
            _ => c,
        }).collect();
        let clean = TAG.replace_all(&clean, "");
        NUMBER.replace_all(&clean, |c: &regex::Captures| {
            let digits = c[0].trim_start_matches('0');
            if digits.is_empty() { "0".to_string() } else { digits.to_string() }
        }).chars().filter(|c| !c.is_whitespace() && !"._-[]".contains(*c)).collect()
    }
    if name == base { return Some(1); }
    let stripped = LANGUAGE.replace(name, "");
    if stripped == base { return Some(0); }
    let token = key(base);
    if token.is_empty() || token != key(&stripped) { return None; }
    Some(if stripped == name { 3 } else { 2 })
}

#[test]
fn pairs_subtitles_by_episode_and_language_without_guessing_ties() {
    let video = Path::new("僕のヒーローアカデミア 第6期 第4話.mkv");
    let sub = |s: &str| PathBuf::from(format!("僕のヒーローアカデミア 第6期 第{s}"));
    assert_eq!(best_side(video, "Vídeo", &[sub("40話.srt"),sub("4話.en.srt"),sub("04話 [日本語].srt")]),Some(sub("04話 [日本語].srt")));
    assert_eq!(best_side(video, "Vídeo", &[sub("4話.srt"),sub("4話.jpn.ass")]),Some(sub("4話.jpn.ass")));
    assert_eq!(best_side(video, "Vídeo", &[sub("4話.ja.vtt"),sub("4話.jpn.ass")]),None);
    assert_eq!(subtitle_rank("serie s02e004 [1080p]", "serie.s2e4.ja.cc"),Some(2));
    assert_eq!(subtitle_rank("serie [04]", "serie [05]"),None);
    assert_eq!(subtitle_rank("serie s06e04", "serie s05e04"),None);
}

fn best_side(path: &Path, k: &str, sides: &[PathBuf]) -> Option<PathBuf> {
    let base = stem(path).to_lowercase();
    let mut found = Vec::new();
    for file in sides {
        let ending = ext(&file);
        let name = stem(&file).to_lowercase();
        let rank = match k {
            "Novel" if study::AUDIO.contains(&ending.as_str()) && name == base => 0,
            "Mangá" if ending == "mokuro" && name == base => 0,
            "Vídeo" | "Escuta" if ["srt", "ass", "vtt"].contains(&ending.as_str()) => {
                let Some(score) = subtitle_rank(&base, &name) else { continue };
                score
            }
            _ => continue,
        };
        found.push((rank, file.clone()))
    }
    found.sort();
    if matches!(k, "Vídeo" | "Escuta") && found.len() > 1 && found[0].0 == found[1].0 {
        return None;
    }
    found.into_iter().next().map(|x| x.1)
}
fn side_signature(path: &str) -> String {
    if path.is_empty() {
        return String::new();
    }
    format!(
        "{}|{}",
        path,
        signature(Path::new(path)).unwrap_or_default()
    )
}
fn refresh(c: &Connection, key: &str) -> Result<()> {
    c.execute(
        "UPDATE jobs SET revision=revision+1,state='queued',detail='',done=0,total=0 WHERE work=?",
        [key],
    )?;
    Ok(())
}
pub fn pin(c: &Connection, key: &str, path: &str) -> Result<()> {
    let stored = managed::side(c, key, "Vídeo", path, true)?;
    let path = stored.as_str();
    c.execute("UPDATE works SET subtitle=? WHERE id=?", params![path, key])?;
    c.execute(
        "UPDATE files SET pinned=1,side=? WHERE work=?",
        params![side_signature(path), key],
    )?;
    refresh(c, key)
}
pub fn pin_narration(c: &Connection, key: &str, path: &str) -> Result<()> {
    c.execute("DELETE FROM chapter_sets WHERE book=?", [key])?;
    attach(c, key, "Novel", path, true)?;
    refresh(c, key)
}
fn attachment_signature(kind: &str, side: &str) -> String {
    let mut key = side_signature(side);
    if kind == "Novel" && !side.is_empty() {
        if let Some(srt) = companion(Path::new(side), "Escuta") {
            key.push_str(&side_signature(&srt.to_string_lossy()));
        }
    }
    key
}
pub(crate) fn attach(c: &Connection, key: &str, k: &str, side: &str, pin: bool) -> Result<()> {
    let owned = managed::side(c, key, k, side, pin)?;
    let side = owned.as_str();
    if k == "Novel" {
        let previous = study::attachment(c, key)?.unwrap_or_default();
        if previous != side && can_sync(c, key)? {
            c.execute("DELETE FROM annotations WHERE work=? AND field IN ('sync','syncOrigin','syncMeta')",[key])?;
        }
        if !side.is_empty() {
            c.execute(
                "INSERT OR REPLACE INTO narration VALUES(?,?)",
                params![key, side],
            )?;
        } else {
            c.execute("DELETE FROM narration WHERE work=?", [key])?;
        }
    } else if k != "Mangá" {
        c.execute("UPDATE works SET subtitle=? WHERE id=?", params![side, key])?;
    }
    c.execute(
        "UPDATE files SET side=?,pinned=? WHERE work=?",
        params![attachment_signature(k, side), pin, key],
    )?;
    Ok(())
}
fn insert(c: &Connection, p: &Value, hash: &str, sig: &str) -> Result<String> {
    let key = id();
    let path = required(p, "path")?;
    let k = required(p, "kind")?;
    let k = if p["plan"].is_null() && k == "Novel" && (kind(Path::new(path)) == Some("Mangá") || comic_epub(Path::new(path))) {
        "Mangá"
    } else {
        k
    };
    c.execute(
        "INSERT INTO works(id,title,kind,path,progress,status,changed) VALUES(?,?,?,?,?,?,?)",
        params![
            key,
            required(p, "title")?,
            k,
            path,
            text(p, "progress"),
            p["status"].as_str().unwrap_or("Em andamento"),
            stamp()
        ],
    )?;
    register(c, &key, Path::new(path), k, hash, sig, false)?;
    if !p["plan"].is_null() {
        plan::remember(c, &key, p)?;
    }
    if p["plan"].is_null() || p["external"] != true {
        managed::adopt(c, &key, Path::new(path), hash)?;
    }
    let sub = text(p, "subtitle");
    let skip = p["skipSubtitle"] == true && matches!(k, "Vídeo" | "Escuta");
    let auto = if skip { PathBuf::new() } else { companion(Path::new(path), k).unwrap_or_default() };
    attach(
        c,
        &key,
        k,
        if sub.is_empty() {
            auto.to_str().unwrap_or("")
        } else {
            sub
        },
        skip || !sub.is_empty(),
    )?;
    event(c, "work", &key, p)?;
    Ok(key)
}
fn existing(c: &Connection, path: &str) -> Result<Option<String>> {
    Ok(c.query_row(
        "SELECT id FROM works WHERE path=?1 COLLATE NOCASE UNION SELECT work FROM media_origins WHERE source=?1 COLLATE NOCASE",
        [path],
        |r| r.get(0),
    )
    .optional()?)
}
fn missing(c: &Connection, hash: &str) -> Result<Vec<String>> {
    let mut keys = vec![];
    for x in rows(
        c,
        "SELECT f.work,coalesce(m.source,w.path) path FROM files f JOIN works w ON w.id=f.work LEFT JOIN media_origins m ON m.work=w.id WHERE f.digest=?",
        [hash],
    )?
    .as_array()
    .unwrap()
    {
        if !Path::new(text(x, "path")).is_file() {
            keys.push(text(x, "work").to_owned());
        }
    }
    Ok(keys)
}
fn relocate(c: &Connection, key: &str, path: &str, sig: &str) -> Result<()> {
    let digest: String =
        c.query_row("SELECT digest FROM files WHERE work=?", [key], |r| r.get(0))?;
    ensure!(sig == signature(Path::new(path))?, "Origem alterada");
    if c.prepare("SELECT 1 FROM library_decisions WHERE work=? AND external=1")?.exists([key])? {
        c.execute("UPDATE works SET path=? WHERE id=?", params![path,key])?;
        c.execute("UPDATE files SET signature=?,online=1 WHERE work=?",params![sig,key])?;
    } else {
        managed::adopt(c, key, Path::new(path), &digest)?;
    }
    c.execute("UPDATE editions SET location=? WHERE id=(SELECT edition FROM parts WHERE work=?) AND NOT EXISTS(SELECT 1 FROM editions e2 WHERE e2.location=? AND e2.kind=editions.kind)",params![Path::new(path).parent().unwrap_or(Path::new(path)).to_string_lossy(),key,Path::new(path).parent().unwrap_or(Path::new(path)).to_string_lossy()])?;
    event(c, "moved", key, &json!({"path":path}))?;
    refresh(c, key)
}
pub fn manual(c: &mut Connection, p: &Value) -> Result<Value> {
    let raw = required(p, "path")?;
    let path = Path::new(raw);
    let sig = signature(path)?;
    let hash = fingerprint(path)?;
    if !p["plan"].is_null() {
        plan::validate_import(p, path, &hash)?;
        if let Some(sig) = p["subtitleSignature"].as_str() {
            let file = media::verify_file(required(p,"subtitle")?, &["srt","vtt","ass"])?;
            ensure!(file.parent()==path.parent() && signature(&file)?==sig
                && subtitle_rank(&stem(path).to_lowercase(),&stem(&file).to_lowercase()).is_some(),
                "Legenda alterada. Confira as opções novamente.");
        }
        ensure!(sig == signature(path)?, "O arquivo mudou durante a importação.");
    }
    let tx = c.transaction_with_behavior(TransactionBehavior::Immediate)?;
    if p["checkpoint"].is_number() {
        plan::check_checkpoint(&tx, p)?;
    }
    // Relink a reinstalled device only by a verified content digest, never a display title.
    let remote=tx.prepare("SELECT w.id FROM works w JOIN settings s ON s.key='v2file:'||w.id
        WHERE w.path='' AND w.kind=? AND s.value=? AND NOT EXISTS(SELECT 1 FROM files WHERE work=w.id)
        AND NOT EXISTS(SELECT 1 FROM settings WHERE key='trash:'||w.id)")?
        .query_map(params![required(p,"kind")?,hash],|r|r.get::<_,String>(0))?.collect::<rusqlite::Result<Vec<_>>>()?;
    ensure!(remote.len()<2,"Mais de uma ficha corresponde ao arquivo. Revise os vínculos antes de importar.");
    if let Some(key)=remote.first().filter(|_|p["external"]!=true){
        let k=required(p,"kind")?;
        register(&tx,key,path,k,&hash,&sig,false)?;
        managed::adopt(&tx,key,path,&hash)?;
        ensure!(tx.prepare("SELECT 1 FROM works WHERE id=? AND path<>''")?.exists([key])?,"Selecione o arquivo original.");
        if !text(p,"subtitle").is_empty(){attach(&tx,key,k,text(p,"subtitle"),true)?;}
        tx.commit()?;
        return Ok(json!(key));
    }
    let mut released=tx.prepare("SELECT w.id FROM works w JOIN files f ON f.work=w.id
        JOIN media_origins m ON m.work=w.id WHERE w.path='' AND f.digest=? AND f.online=0
        AND NOT EXISTS(SELECT 1 FROM settings WHERE key='trash:'||w.id)")?
        .query_map([&hash],|r|r.get::<_,String>(0))?.collect::<rusqlite::Result<Vec<_>>>()?;
    ensure!(released.len()<2,"Mais de uma edição corresponde ao arquivo.");
    if let Some(key)=released.pop() {
        managed::adopt(&tx,&key,path,&hash)?;
        ensure!(tx.prepare("SELECT 1 FROM works WHERE id=? AND path<>''")?.exists([&key])?, "Selecione o arquivo original.");
        tx.commit()?;
        return Ok(json!(key));
    }
    let found = existing(&tx, raw)?;
    if p["skipExisting"] == true {
        // A batch must never revive a trashed item or replace a user's previous import.
        if let Some(key) = &found {
            let previous: String =
                tx.query_row("SELECT digest FROM files WHERE work=?", [key], |r| r.get(0))?;
            ensure!(previous.is_empty() || hash == previous,
                "O arquivo mudou desde a primeira importação. Confira a origem na biblioteca.");
            return Ok(Value::Null);
        }
        if tx.query_row("SELECT EXISTS(SELECT 1 FROM files WHERE digest=?)", [&hash], |r| r.get::<_, bool>(0))? {
            return Ok(Value::Null);
        }
    }
    let key = if let Some(key) = found {
        let original: String =
            tx.query_row("SELECT digest FROM files WHERE work=?", [&key], |r| {
                r.get(0)
            })?;
        ensure!(
            original.is_empty() || original == hash,
            "Já existe uma obra diferente com essa origem. Escolha outro nome."
        );
        managed::adopt(&tx, &key, path, &hash)?;
        key
    } else {
        let moved = missing(&tx, &hash)?;
        ensure!(
            moved.len() < 2,
            "Há mais de uma origem possível. Confira os arquivos pendentes na biblioteca."
        );
        if let Some(key) = moved.first() {
            relocate(&tx, key, raw, &sig)?;
            key.clone()
        } else {
            insert(&tx, p, &hash, &sig)?
        }
    };
    if !text(p, "subtitle").is_empty() {
        attach(&tx, &key, required(p, "kind")?, text(p, "subtitle"), true)?;
        refresh(&tx, &key)?;
    }
    // A manual import explicitly requests the work, even if the same
    // source was put in the trash before. Folder scans never call manual().
    tx.execute("DELETE FROM settings WHERE key='trash:'||?1", [&key])?;
    tx.execute("DELETE FROM observations WHERE path=?", [raw])?;
    tx.commit()?;
    Ok(json!(key))
}
fn walk(dir: &Path, out: &mut BTreeSet<PathBuf>) -> Result<()> {
    let mut issue = None;
    for e in fs::read_dir(dir)? {
        let entry = match e {
            Ok(e) => e,
            Err(err) => {
                issue = Some(err.into());
                continue;
            }
        };
        let Ok(t) = entry.file_type() else { continue };
        if t.is_symlink() {
            continue;
        }
        #[cfg(windows)]
        {
            use std::os::windows::fs::MetadataExt;
            if entry
                .metadata()
                .is_ok_and(|m| m.file_attributes() & 0x400 != 0 && t.is_dir())
            {
                continue;
            }
        }
        if t.is_dir() {
            if let Err(err) = walk(&entry.path(), out) {
                issue = Some(err)
            }
        } else if t.is_file() && kind(&entry.path()).is_some() {
            out.insert(entry.path());
        }
    }
    if let Some(e) = issue {
        return Err(e);
    }
    Ok(())
}
fn inspect(c: &mut Connection, path: &Path, now: i64, sides: &[PathBuf]) -> Result<bool> {
    let raw = path.to_str().context("Caminho ilegível")?;
    let k = kind(path).context("Formato inválido")?;
    let sig = signature(path)?;
    let old = rows(
        c,
        "SELECT f.*,w.subtitle,w.kind,m.attachment,m.source_signature,w.path AS stored FROM files f JOIN works w ON w.id=f.work LEFT JOIN media_origins m ON m.work=w.id WHERE coalesce(m.source,w.path)=? COLLATE NOCASE",
        [raw],
    )?;
    let f = &old[0];
    let key = text(f, "work");
    let pinned = f["pinned"] == 1;
    let unchanged = sig
        == f["source_signature"]
            .as_str()
            .unwrap_or(text(f, "signature"));
    let k = if k == "Novel" && (text(f, "kind") == "Mangá" || (key.is_empty() && comic_epub(path)))
    {
        "Mangá"
    } else {
        k
    };
    let side = if pinned && k == "Novel" {
        study::attachment(c, key)?.unwrap_or_default()
    } else if pinned {
        text(f, "subtitle").to_string()
    } else {
        best_side(path, k, sides)
            .unwrap_or_default()
            .to_string_lossy()
            .into_owned()
    };
    let ss = attachment_signature(k, &side);
    let side_same = ss
        == if pinned {
            text(f, "side")
        } else {
            f["attachment"].as_str().unwrap_or(text(f, "side"))
        };
    if unchanged
        && (side_same || (side.is_empty() && f["attachment"].is_string()))
        && f["online"] == 1
    {
        if c.prepare_cached("SELECT 1 FROM observations WHERE path=?")?
            .exists([raw])?
        {
            c.execute("DELETE FROM observations WHERE path=?", [raw])?;
        }
        return Ok(false);
    }
    let marker = format!("{sig}|{ss}");
    let prior = rows(c, "SELECT * FROM observations WHERE path=?", [raw])?;
    if text(&prior[0], "signature") != marker {
        c.execute(
            "INSERT OR REPLACE INTO observations(path,signature,since) VALUES(?,?,?)",
            params![raw, marker, now],
        )?;
        return Ok(false);
    }
    if now - prior[0]["since"].as_i64().unwrap_or(now) < 2500 {
        return Ok(false);
    }
    let hash = if unchanged {
        text(f, "digest").to_owned()
    } else {
        fingerprint(path)?
    };
    ensure!(sig == signature(path)?, "A cópia continua");
    if !unchanged {
        if matches!(k, "Vídeo" | "Escuta") {
            let streams = media::video_tracks(path);
            let required = if k == "Vídeo" { "video" } else { "audio" };
            ensure!(
                streams
                    .as_array()
                    .is_some_and(|v| v.iter().any(|s| s["codec_type"] == required)),
                "FFprobe não conseguiu validar a mídia. Aguardando a cópia ou o FFmpeg."
            );
        }
        if matches!(ext(path).as_str(), "zip" | "cbz" | "epub") {
            let mut z = zip::ZipArchive::new(fs::File::open(path)?)
                .context("Arquivo compactado incompleto")?;
            if ext(path) == "epub" {
                z.by_name("META-INF/container.xml")
                    .context("EPUB inválido")?;
            } else {
                ensure!(
                    z.file_names().any(|s| matches!(
                        ext(Path::new(s)).as_str(),
                        "jpg" | "jpeg" | "png" | "webp"
                    )),
                    "Sem páginas de mangá no arquivo"
                );
            }
        }
    }
    let tx = c.transaction_with_behavior(TransactionBehavior::Immediate)?;
    if key.is_empty() {
        if existing(&tx, raw)?.is_some() {
            return Ok(false);
        }
        let matches = missing(&tx, &hash)?;
        ensure!(
            matches.len() < 2,
            "Mais de uma origem possível. Escolha o vínculo."
        );
        if let Some(old) = matches.first() {
            relocate(&tx, old, raw, &sig)?;
            if !tx.query_row("SELECT pinned FROM files WHERE work=?", [old], |r| {
                r.get::<_, bool>(0)
            })? {
                attach(&tx, old, k, &side, false)?;
            }
        } else {
            insert(
                &tx,
                &json!({"path":raw,"kind":k,"title":stem(path)}),
                &hash,
                &sig,
            )?;
        }
    } else {
        ensure!(
            text(f, "digest").is_empty() || text(f, "digest") == hash,
            "O conteúdo foi substituído. Confirme se é a mesma parte."
        );
        ensure!(tx.execute("UPDATE files SET signature=?,digest=?,online=1 WHERE work=? AND pinned=? AND side=? AND signature=?",params![if f["source_signature"].is_string(){text(f,"signature")}else{&sig},hash,key,pinned,text(f,"side"),text(f,"signature")])?==1,"Vínculo alterado durante a leitura");
        if f["attachment"].is_string() && (!unchanged || f["online"] != 1) {
            managed::adopt(&tx, key, path, &hash)?;
        }
        if !side.is_empty() || f["attachment"].is_null() {
            attach(&tx, key, k, &side, pinned)?;
        }
        refresh(&tx, key)?;
    }
    tx.execute("DELETE FROM observations WHERE path=?", [raw])?;
    tx.commit()?;
    Ok(true)
}
pub fn scan(c: &mut Connection, now: i64) -> Result<Value> {
    let mut paths = BTreeSet::new();
    for item in rows(c, "SELECT path FROM folders", [])?.as_array().unwrap() {
        let dir = text(item, "path");
        let issue = walk(Path::new(dir), &mut paths)
            .err()
            .map(|e| e.to_string())
            .unwrap_or_default();
        c.execute(
            "UPDATE folders SET warning=? WHERE path=? AND warning<>?",
            params![issue, dir, issue],
        )?;
    }
    let mut changed = false;
    for x in rows(
        c,
        "SELECT w.id,w.path,f.online,m.source FROM works w JOIN files f ON f.work=w.id LEFT JOIN media_origins m ON m.work=w.id",
        [],
    )?
    .as_array()
    .unwrap()
    {
        let p = PathBuf::from(text(x, "path"));
        if let Some(src)=x["source"].as_str(){
            paths.remove(&p);
            if Path::new(src).is_file(){paths.insert(PathBuf::from(src));}
        }else if p.is_file(){paths.insert(p.clone());}
        if !p.is_file() && x["online"] == 1 {
            c.execute("UPDATE files SET online=0 WHERE work=?", [text(x, "id")])?;
            changed = true;
        }
    }
    for obs in rows(c, "SELECT path FROM observations", [])?
        .as_array()
        .unwrap()
    {
        if !paths.contains(Path::new(text(obs, "path"))) {
            c.execute("DELETE FROM observations WHERE path=?", [text(obs, "path")])?;
        }
    }
    let plans = chapters::discover(c, &mut paths)?;
    let mut count = 0;
    let mut directories = std::collections::HashMap::new();
    for p in paths {
        if managed::local(c, &p)? {
            continue;
        }
        let folder = p.parent().unwrap_or(&p);
        let sides = directories
            .entry(folder.to_path_buf())
            .or_insert_with(|| sidecars(folder));
        match inspect(c, &p, now, sides) {
            Ok(true) => {
                changed = true;
                count += 1;
            }
            Ok(false) => {}
            Err(e) => {
                c.execute(
                    "UPDATE observations SET warning=? WHERE path=?",
                    params![format!("{e:#}"), p.to_string_lossy()],
                )?;
            }
        }
        if count >= 24 {
            break;
        }
    }
    changed |= chapters::observe(c, plans, now)?;
    Ok(json!(changed))
}
#[test]
fn passage_search_filters_pages_and_keeps_disconnected_hits() -> Result<()> {
    let mut c = Connection::open_in_memory()?;
    c.execute_batch(
        "CREATE TABLE works(id TEXT PRIMARY KEY,title TEXT,kind TEXT,changed INTEGER);
         CREATE TABLE jobs(work TEXT,state TEXT);
         CREATE TABLE files(work TEXT,online INTEGER);
         CREATE TABLE passages(work TEXT,line INTEGER,position REAL,body TEXT);
         CREATE TABLE settings(key TEXT);
         INSERT INTO works VALUES('a','星','Vídeo',7),('b','月','Novel',6),('c','海','Novel',8);
         INSERT INTO jobs SELECT id,'done' FROM works;
         INSERT INTO files VALUES('a',1),('b',0),('c',1);
         INSERT INTO settings VALUES('trash:c');
         INSERT INTO passages VALUES('a',2,39.25,'底上げ'),('a',3,57,'底上げする'),
            ('b',0,0,'底上げ'),('c',0,0,'底上げ');",
    )?;
    let mut run = |p: Value| action(Path::new("."), &mut c, &p, None);
    assert_eq!(run(json!({"op":"passageIndex"}))?.as_array().unwrap().len(), 2);
    let find = json!({"op":"find","query":"底上げ","ids":["a","b"],"limit":1});
    let first = run(find.clone())?;
    assert_eq!(first.as_array().unwrap().len(), 1);
    assert_eq!(first[0]["position"], 39.25);
    let mut next = find;
    next["offset"] = json!(2);
    assert_eq!(run(next)?[0]["online"], 0);
    assert_eq!(run(json!({"op":"find","query":"底上げ","ids":["b"]}))?[0]["work"], "b");
    assert_eq!(run(json!({"op":"find","query":"底上げ"}))?.as_array().unwrap().len(), 3);
    Ok(())
}
#[test]
fn readiness_and_following_use_the_current_schema() -> Result<()> {
    let path=std::env::temp_dir().join(id());
    let mut c=data::open(&path)?;
    assert!(status(&c)?["jobs"].is_array());
    assert!(action(&path,&mut c,&json!({"op":"sequence","work":"absent"}),None)?.is_array());
    drop(c);
    fs::remove_dir_all(path)?;
    Ok(())
}
fn status(c: &Connection) -> Result<Value> {
    Ok(
        json!({"folders":rows(c,"SELECT * FROM folders ORDER BY path",[])?,
 "problems":rows(c,"SELECT path,warning FROM observations ORDER BY warning DESC,path",[])?,
 "paused":paused(c)?,
 "jobs":rows(c,"SELECT j.*,w.title,w.kind,f.online,EXISTS(SELECT 1 FROM passages p WHERE p.work=j.work AND p.body<>'') AS indexed,(SELECT count(*) FROM pages p WHERE p.work=j.work) AS pageCount,(w.subtitle<>'' OR EXISTS(SELECT 1 FROM pages p WHERE p.work=j.work AND p.body<>'')) AS availableText,EXISTS(SELECT 1 FROM annotations a WHERE a.work=j.work AND a.field='studioOutput') AS output,EXISTS(SELECT 1 FROM narration n WHERE n.work=j.work) OR EXISTS(SELECT 1 FROM chapter_sets g WHERE g.book=j.work) AS audio FROM jobs j JOIN works w ON j.work=w.id JOIN files f ON f.work=w.id WHERE NOT EXISTS(SELECT 1 FROM settings WHERE key='trash:'||w.id) ORDER BY j.state='running' DESC,j.state='queued' DESC,j.priority DESC,j.rowid",[])?,
 "proposals":rows(c,"SELECT p.*,e.sentence,e.target,e.pos,w.title FROM proposals p JOIN examples e ON e.id=p.example JOIN works w ON w.id=e.work",[])?}),
    )
}
fn paused(c: &Connection) -> Result<bool> {
    Ok(
        c.prepare("SELECT 1 FROM settings WHERE key='paused' AND value='yes'")?
            .exists([])?,
    )
}
fn next(c: &mut Connection) -> Result<Value> {
    let tx = c.transaction_with_behavior(TransactionBehavior::Immediate)?;
    if paused(&tx)? {
        return Ok(Value::Null);
    }
    let result = rows(
        &tx,
        "SELECT j.*,w.kind,w.path,w.subtitle,f.side FROM jobs j JOIN files f ON j.work=f.work JOIN works w ON w.id=j.work WHERE NOT EXISTS(SELECT 1 FROM settings WHERE key='trash:'||w.id) AND f.online=1 AND f.digest<>'' AND j.state='queued' AND NOT EXISTS(SELECT 1 FROM observations o WHERE o.path=w.path) AND NOT EXISTS(SELECT 1 FROM chapter_pending p WHERE p.book=w.id) ORDER BY priority DESC,j.rowid LIMIT 1",
        [],
    )?;
    let v = result[0].clone();
    if !v.is_null() {
        tx.execute(
            "UPDATE jobs SET state='running' WHERE work=?",
            [text(&v, "work")],
        )?;
    }
    tx.commit()?;
    Ok(v)
}
fn confirm(c: &mut Connection, p: &Value) -> Result<()> {
    let raw = required(p, "path")?;
    let path = Path::new(raw);
    let sig = signature(path)?;
    let hash = fingerprint(path)?;
    let tx = c.transaction_with_behavior(TransactionBehavior::Immediate)?;
    let message: String = tx.query_row(
        "SELECT warning FROM observations WHERE path=?",
        [raw],
        |r| r.get(0),
    )?;
    ensure!(
        message.starts_with("O conteúdo") || message.starts_with("Mais de uma"),
        "Aguarde nova verificação"
    );
    if let Some(key) = existing(&tx, raw)? {
        tx.execute(
            "UPDATE files SET digest=?,signature=?,online=1,id=? WHERE work=?",
            params![hash, sig, id(), key],
        )?;
        managed::adopt(&tx, &key, path, &hash)?;
        tx.execute("DELETE FROM pages WHERE work=?", [&key])?;
        refresh(&tx, &key)?;
    } else {
        let key = required(p, "work")?;
        ensure!(
            missing(&tx, &hash)?.contains(&key.to_owned()),
            "A origem mudou"
        );
        relocate(&tx, key, raw, &sig)?;
    }
    tx.execute("DELETE FROM observations WHERE path=?", [raw])?;
    tx.commit()?;
    Ok(())
}
fn can_sync(c: &Connection, work: &str) -> Result<bool> {
    let saved: Option<String> = c
        .query_row(
            "SELECT value FROM annotations WHERE work=? AND field='sync'",
            [work],
            |r| r.get(0),
        )
        .optional()?;
    let Some(value) = saved else { return Ok(true) };
    let marker = json!(format!("{:x}", Sha256::digest(&value))).to_string();
    Ok(
        c.prepare("SELECT 1 FROM annotations WHERE work=? AND field='syncOrigin' AND value=?")?
            .exists(params![work, marker])?,
    )
}
pub fn action(
    root: &Path,
    c: &mut Connection,
    p: &Value,
    app: Option<&tauri::AppHandle>,
) -> Result<Value> {
    let work = text(p, "work");
    let rev = p["revision"].as_i64().unwrap_or(-1);
    match text(p, "op") {
        "listImports" | "saveImport" | "resumeImport" | "dismissImport" => return plan::draft(c, p),
        "undoImport" | "restoreImport" => return plan::change_batch(c,p),
        "batchItems" => return plan::committed(c,required(p,"batch")?),
        "importPreview" => return comic_format::preview(required(p,"path")?,required(p,"digest")?),
        "reconnect" => return plan::reconnect(c,p),
        "sequence" => return rows(c, "SELECT w.id,w.title,w.kind,w.path,l.plan partPlan,pt.number part,f.online fileOnline,s.name series,e.name edition FROM works w LEFT JOIN library_decisions l ON l.work=w.id LEFT JOIN parts pt ON pt.work=w.id LEFT JOIN editions e ON pt.edition=e.id LEFT JOIN series s ON e.series=s.id LEFT JOIN files f ON f.work=w.id WHERE w.kind=(SELECT kind FROM works WHERE id=?) AND NOT EXISTS(SELECT 1 FROM settings WHERE key='trash:'||w.id)",[work]),
        "importTiming" => {
            let path=Path::new(required(p,"path")?);
            ensure!(matches!(kind(path),Some("Vídeo"|"Escuta")) && path.is_file(),"Mídia indisponível.");
            let out=media::cmd("ffprobe").args(["-v","error","-show_entries","format=duration:stream=codec_type:stream_tags=language","-of","json"]).arg(path).output()?;
            return Ok(serde_json::from_slice(&out.stdout)?);
        }
        "subtitleSample" => {
            let path = media::verify_file(required(p,"path")?, &["srt","vtt","ass"])?;
            ensure!(path.metadata()?.len()<4_000_000,"Legenda grande demais para prévia.");
            return Ok(json!(media::timed_text(&path)?));
        }
        "subtitleChoices" => {
            let path = Path::new(required(p,"path")?);
            ensure!(matches!(kind(path),Some("Vídeo"|"Escuta")) && path.is_file(),"Mídia indisponível.");
            return Ok(subtitle_options(path));
        }
        "subtitleForImport" => {
            let path = Path::new(required(p,"path")?);
            let k = kind(path).context("Formato não reconhecido")?;
            ensure!(matches!(k,"Vídeo" | "Escuta") && path.is_file(), "Mídia indisponível.");
            return Ok(json!(companion(path,k)));
        }
        "inspectImport" => return plan::inspect_file(c, required(p,"path")?),
        "organizeParts" => return plan::organize(c, p),
        "linkTitles" => return editorial::save(c, p),
        "editorialRevision" => return Ok(json!(editorial::revision(c)?)),
        "importPaths" => {
            let dir = Path::new(required(p, "folder")?);
            ensure!(dir.is_absolute() && dir.is_dir(), "Pasta indisponível");
            ensure!(!dir.canonicalize()?.starts_with(root.canonicalize()?), "Selecione uma pasta fora dos dados do Nagi.");
            let mut files = BTreeSet::new();
            walk(dir, &mut files)?;
            // Cover art and individual comic pages aren't separate books.
            files.retain(|f| !matches!(ext(f).as_str(), "jpg" | "jpeg" | "png" | "webp"));
            return Ok(json!(files));
        }
        "epubKind" => {
            return Ok(json!(
                if comic_epub(&media::verify_file(required(p, "path")?, &["epub"])?) {
                    "Mangá"
                } else {
                    "Novel"
                }
            ));
        }
        "batch" | "importVolume" | "volumePlan" | "volumeData" | "writeVolume" | "studioOutput"
        | "studioEngine" | "renderSubs" | "volumeCover" => return workshop::action(root, c, p),
        "scan" => return scan(c, stamp()),
        "chapterOrder" => return chapters::preview(p),
        "addAudio" => return chapters::standalone(root, c, p),
        "setChapters" => return chapters::select(c, p),
        "status" => return status(c),
        "watch" => {
            let dir = Path::new(required(p, "path")?);
            ensure!(dir.is_absolute() && dir.is_dir(), "Pasta indisponível");
            let a = dir.canonicalize()?;
            let b = root.canonicalize()?;
            ensure!(
                !a.starts_with(&b) && !b.starts_with(&a),
                "Selecione uma pasta de mídia separada dos dados do Nagi"
            );
            c.execute(
                "INSERT OR IGNORE INTO folders(path) VALUES(?)",
                [text(p, "path")],
            )?;
        }
        "forget" => {
            c.execute("DELETE FROM folders WHERE path=?", [required(p, "path")?])?;
        }
        "pause" => {
            c.execute(
                "INSERT OR REPLACE INTO settings VALUES('paused',?)",
                [if p["value"] == true { "yes" } else { "no" }],
            )?;
        }
        "reset" => {
            c.execute(
                "UPDATE jobs SET state='queued',revision=revision+1 WHERE state='running'",
                [],
            )?;
            return Ok(json!(comic_format::repair(c)? + recover_volumes(c)?));
        }
        "retry" => refresh(c, work)?,
        "priority" => {
            c.execute(
                "UPDATE jobs SET priority=? WHERE work=?",
                params![stamp(), work],
            )?;
        }
        "confirm" => confirm(c, p)?,
        "next" => return next(c),
        "sync" => {
            let tx = c.transaction_with_behavior(TransactionBehavior::Immediate)?;
            if !can_sync(&tx, work)? {
                return Ok(json!(false));
            }
            let value = p["items"].to_string();
            let changed=tx.execute("INSERT OR REPLACE INTO annotations SELECT work,'sync',? FROM jobs WHERE work=? AND revision=? AND state='running'",params![value,work,rev])?;
            if changed == 1 {
                let marker = json!(format!("{:x}", Sha256::digest(&value))).to_string();
                tx.execute(
                    "INSERT OR REPLACE INTO annotations VALUES(?,'syncOrigin',?)",
                    params![work, marker],
                )?;
                if let Some(meta) = p.get("meta") {
                    tx.execute(
                        "INSERT OR REPLACE INTO annotations VALUES(?,'syncMeta',?)",
                        params![work, meta.to_string()],
                    )?;
                }
            }
            tx.commit()?;
            return Ok(json!(changed == 1));
        }
        "load" => {
            if rev >= 0 {
                chapters::prepare(root, c, work, rev)?;
            }
            let mut data = load(root, c, work, app)?;
            if rev >= 0 {
                data["studio"] = json!(workshop::pending(c, work)?);
                data["autoBook"] = json!(data["studio"] != true && workshop::auto_book(root, c, &data));
            }
            return Ok(data);
        }
        "speech" => {
            let srt = required(p, "srt")?;
            ensure!(
                srt.contains("-->") && srt.len() <= 32_000_000,
                "Legenda inválida"
            );
            let tx = c.transaction_with_behavior(TransactionBehavior::Immediate)?;
            let digest:Option<String>=tx.query_row("SELECT f.digest FROM files f JOIN jobs j ON f.work=j.work JOIN works w ON w.id=f.work WHERE f.work=? AND j.revision=? AND j.state='running' AND w.kind='Escuta'",params![work,rev],|r|r.get(0)).optional()?;
            let Some(digest) = digest else {
                return Ok(json!(false));
            };
            ensure!(
                digest.len() == 64 && digest.bytes().all(|b| b.is_ascii_hexdigit()),
                "Arquivo sem identificação"
            );
            let folder = root.join("prepared");
            fs::create_dir_all(&folder)?;
            let temp = folder.join(format!("{}.tmp", id()));
            fs::write(&temp, srt)?;
            fs::rename(temp, folder.join(format!("{digest}-speech.srt")))?;
            tx.commit()?;
            return Ok(json!(true));
        }
        "progress" => {
            let tx = c.transaction_with_behavior(TransactionBehavior::Immediate)?;
            if let Some(body) = p["body"].as_str() {
                tx.execute("INSERT OR REPLACE INTO pages SELECT work,?,? FROM jobs WHERE work=? AND revision=? AND state='running'",params![p["page"].as_i64(),body,work,rev])?;
                if p["layout"]["bubbles"].is_array() {
                    tx.execute("INSERT INTO page_layouts SELECT work,?,? FROM jobs WHERE work=? AND revision=? AND state='running'",params![p["page"].as_i64(),p["layout"].to_string(),work,rev])?;
                }
            }
            let defer=paused(&tx)?||tx.prepare("SELECT 1 FROM jobs j JOIN files f ON j.work=f.work WHERE NOT EXISTS(SELECT 1 FROM settings WHERE key='trash:'||j.work) AND j.state='queued' AND f.online AND f.digest<>'' AND priority>(SELECT priority FROM jobs WHERE work=?)")?.exists([work])?;
            let n=tx.execute("UPDATE jobs SET done=?,total=?,state=?,detail=? WHERE work=? AND revision=? AND state='running'",params![p["done"].as_i64(),p["total"].as_i64(),if defer{"queued"}else{"running"},text(p,"label"),work,rev])?;
            tx.commit()?;
            return Ok(json!(!defer && n == 1));
        }
        "finish" => {
            let state = required(p, "state")?;
            ensure!(
                matches!(state, "done" | "waiting" | "error"),
                "Estado inválido"
            );
            let tx = c.transaction_with_behavior(TransactionBehavior::Immediate)?;
            let n=tx.execute("UPDATE jobs SET state=?,priority=0,detail=?,report=COALESCE(?,report) WHERE work=? AND revision=? AND state='running'",params![state,text(p,"detail"),p.get("report").map(Value::to_string),work,rev])?;
            if n == 1 {
                if state == "done" {
                    tx.execute(
                        "DELETE FROM annotations WHERE work=? AND field='studioJob'",
                        [work],
                    )?;
                }
                tx.execute("DELETE FROM passages WHERE work=?", [work])?;
                if state == "done" && p["lines"].is_array() {
                    tx.execute("INSERT INTO passages SELECT ?1,key,coalesce(json_extract(a.value,'$.s'),a.key),json_extract(a.value,'$.body') FROM json_each(?2) a WHERE trim(json_extract(a.value,'$.body'))<>''",params![work,p["lines"].to_string()])?;
                }
            }
            tx.commit()?;
            return Ok(json!(n == 1));
        }
        "studySample" => {
            // Distribute a bounded sample over the entire local text. Keep
            // the original row and character totals, including blank OCR pages.
            let tx=c.unchecked_transaction()?;
            let mut info=rows(&tx,"SELECT max(j.total,count(p.line)) AS total,count(p.line) AS readable,
                sum(length(p.body)) AS characters, max(p.position)-min(p.position) AS span
                FROM jobs j JOIN files f ON f.work=j.work JOIN passages p ON p.work=j.work
                WHERE j.work=?1 AND j.state='done' AND f.online=1
                AND NOT EXISTS(SELECT 1 FROM settings WHERE key='trash:'||?1)
                GROUP BY j.work",[work])?[0].clone();
            if !info.is_null() {
                // Match immersion.js, counting Unicode scalars, not UTF-8 bytes.
                // Keep entire short works. For larger works stream through the
                // index once and send only the selected spans across the bridge.
                let total = info["characters"].as_u64().unwrap_or(0);
                let mut stmt = tx.prepare("SELECT body,length(body) FROM passages WHERE work=? ORDER BY line")?;
                let mut cursor = stmt.query([work])?;
                let (mut base, mut slot) = (0u64, 0u64);
                let mut lines = Vec::new();
                while let Some(row) = cursor.next()? {
                    let size = row.get::<_, i64>(1)? as u64;
                    if total <= 72000 {
                        lines.push(json!({"body":row.get::<_,String>(0)?}));
                        continue;
                    }
                    let mut remaining = row.get_ref(0)?.as_str()?.chars();
                    let mut skipped = 0;
                    while slot < 300 {
                        let a = slot*total/300;
                        let b = (slot+1)*total/300;
                        let start = a+(b-a-240)*((slot*137+37)%300)/299;
                        if start >= base+size { break; }
                        let from = start.saturating_sub(base);
                        let to = (start+240-base).min(size);
                        if from < to {
                            let body: String = remaining.by_ref().skip((from-skipped) as usize)
                                .take((to-from) as usize).collect();
                            lines.push(json!({"body":body}));
                            skipped = to;
                        }
                        if start+240 > base+size { break; }
                        slot += 1;
                    }
                    base += size;
                }
                info["lines"] = Value::Array(lines);
                info["sampled"] = json!(total > 72000);
            }
            tx.commit()?;
            return Ok(info);
        }
        "findExamples" => {
            let stem = required(p, "stem")?.trim();
            let term = required(p, "term")?.trim();
            ensure!(!term.is_empty() && !stem.is_empty(), "Escolha um termo.");
            // Apply progress and availability before the limit. The client
            // checks inflections against the original, unmodified text.
            return rows(c, "WITH candidates AS (
                SELECT p.work,w.title,w.kind,p.position,p.body,p.line,
                    row_number() OVER(ORDER BY w.changed DESC,p.work,p.line)-1 AS seq,
                    count(*) OVER() AS n,
                    f.digest AS fileRevision,j.revision AS processingRevision
                FROM passages p JOIN works w ON w.id=p.work
                JOIN files f ON f.work=w.id JOIN jobs j ON j.work=w.id
                WHERE f.online=1 AND j.state='done'
                AND NOT EXISTS(SELECT 1 FROM settings WHERE key='trash:'||w.id)
                AND (?1 OR w.status='Concluída' OR
                    (p.position<=w.position AND (w.position>0 OR EXISTS(
                        SELECT 1 FROM sessions s WHERE s.work=w.id AND s.seconds>0))))
                AND (instr(p.body,?2)>0 OR (?2<>?3 AND instr(p.body,?3)>0)
                     OR (?4<>'' AND instr(p.body,?4)>0))
                AND length(p.body)<=2000
                ) SELECT * FROM candidates
                WHERE n<=400 OR seq=0 OR (seq*399)/(n-1)<>((seq-1)*399)/(n-1)
                ORDER BY seq",
                params![p["includeFuture"] == true, stem, term, text(p,"readingStem")]);
        }
        "passageIndex" => {
            return rows(
                c,
                "SELECT w.id AS work FROM works w JOIN jobs j ON j.work=w.id
                 WHERE j.state='done' AND EXISTS(SELECT 1 FROM passages p WHERE p.work=w.id)
                 AND NOT EXISTS(SELECT 1 FROM settings WHERE key='trash:'||w.id)",
                params![],
            );
        }
        "find" => {
            let query = required(p, "query")?.trim();
            return rows(
                c,
                "SELECT p.work,w.title,w.kind,p.position,p.body,p.line,f.online FROM passages p JOIN works w ON w.id=p.work JOIN files f ON f.work=w.id JOIN jobs j ON j.work=w.id WHERE NOT EXISTS(SELECT 1 FROM settings WHERE key='trash:'||w.id) AND j.state='done' AND instr(p.body,?1)>0 AND (?2='' OR p.work=?2) AND (?3='' OR p.work IN (SELECT value FROM json_each(?3))) ORDER BY w.changed DESC,p.work,p.line LIMIT ?4 OFFSET ?5",
                params![
                    query, work, p["ids"].as_array().map(|ids| serde_json::json!(ids).to_string()).unwrap_or_default(),
                    p["limit"].as_i64().unwrap_or(101).clamp(1, 101),
                    p["offset"].as_i64().unwrap_or(0).max(0)
                ],
            );
        }
        "shelves" => {
            let tx = c.transaction_with_behavior(TransactionBehavior::Immediate)?;
            tx.execute("DELETE FROM shelves WHERE work=?", [work])?;
            for name in text(p, "names")
                .split(',')
                .map(str::trim)
                .filter(|x| !x.is_empty())
            {
                tx.execute(
                    "INSERT OR IGNORE INTO shelves VALUES(?,?)",
                    params![work, name],
                )?;
            }
            tx.commit()?;
        }
        _ => bail!("Comando da biblioteca desconhecido"),
    }
    Ok(json!(true))
}

pub fn subtitle(
    root: &Path,
    c: &Connection,
    key: &str,
    path: &Path,
    sub: &str,
    streams: &Value,
    prepare: bool,
) -> Result<Option<String>> {
    if !sub.is_empty() && Path::new(sub).is_file() {
        return media::timed_text(Path::new(sub)).map(Some);
    }
    let hash: String = c.query_row("SELECT digest FROM files WHERE work=?", [key], |r| r.get(0))?;
    if hash.is_empty() {
        return Ok(None);
    }
    let folder = root.join("prepared");
    fs::create_dir_all(&folder)?;
    let embedded = folder.join(format!("{hash}-ja.srt"));
    if embedded.is_file() {
        return media::timed_text(&embedded).map(Some);
    }
    if let Some(n) = japanese(streams, "subtitle") {
        if let Ok(data) = media::subs(path, n as u64) {
            if !data.trim().is_empty() {
                if prepare {
                    fs::write(embedded, &data)?;
                }
                return Ok(Some(data));
            }
        }
    }
    let generated = folder.join(format!("{hash}-speech.srt"));
    if generated.is_file() {
        return media::timed_text(&generated).map(Some);
    }
    Ok(None)
}
fn load(root: &Path, c: &Connection, key: &str, app: Option<&tauri::AppHandle>) -> Result<Value> {
    let (raw, k, sub) = data::work(c, key)?;
    let path = Path::new(&raw);
    ensure!(path.is_file(), "Arquivo indisponível");
    if let Some(a) = app {
        a.asset_protocol_scope().allow_file(path)?;
    }
    let mut v = json!({"path":raw,"kind":k,"notes":rows(c,"SELECT field,value FROM annotations WHERE work=? AND field IN ('ocr','sync')",[key])?});
    if k == "Vídeo" || k == "Escuta" {
        v["linked"] = if sub.is_empty() {
            v["chapterSubs"] = chapters::listening_subs(c, key)?;
            chapters::linked(c, key)?
        } else {
            json!([])
        };
        let streams = media::video_tracks(path);
        ensure!(
            streams.as_array().is_some_and(|a| !a.is_empty()),
            "O FFprobe não conseguiu validar o arquivo."
        );
        v["sub"] = json!(subtitle(root, c, key, path, &sub, &streams, true)?);
        if v["sub"].is_null() && k == "Vídeo" && !workshop::pending(c, key)? {
            v["sub"] = json!(transcribe(root, c, key, path, &streams,None)?);
        }
    } else if k == "Novel" {
        v["automatic"] = json!(can_sync(c, key)?);
        if ext(path) == "txt" {
            v["content"] = json!(media::timed_text(path)?);
        }
        if let Some(track) = study::attachment(c, key)?.filter(|p| Path::new(p).is_file()) {
            if let Some(reference) = companion(Path::new(&track), "Escuta") {
                v["sub"] = json!(media::timed_text(&reference).ok());
            }
            let o = media::cmd("ffprobe")
                .args([
                    "-v",
                    "error",
                    "-show_entries",
                    "format=duration",
                    "-of",
                    "csv=p=0",
                ])
                .arg(track)
                .output()?;
            v["duration"] = json!(
                String::from_utf8_lossy(&o.stdout)
                    .trim()
                    .parse::<f64>()
                    .ok()
            );
        }
    } else if k == "Mangá" {
        if let Some(file) = companion(path, &k) {
            v["mokuro"] = json!(media::timed_text(&file)?);
        }
        v["pages"] = rows(
            c,
            "SELECT number,body,layout IS NOT NULL AS ready,
                json_extract(layout,'$.device') AS device, json_array_length(layout,'$.bubbles') AS regions
                FROM pages LEFT JOIN page_layouts USING(work,number) WHERE work=?",
            [key],
        )?;
    }
    if k == "Novel" {
        v["chapterSubs"] = chapters::subtitles(c, key)?;
    }
    Ok(v)
}
fn transcribe(
    root: &Path,
    c: &Connection,
    key: &str,
    path: &Path,
    streams: &Value,
    excerpt: Option<(f64,f64,u64)>,
) -> Result<Option<String>> {
    let engine = crate::accelerator::local_component(root, "speech", "whisper-cli.exe");
    let cli = engine.join("whisper-cli.exe");
    let model = engine.join("ggml-base.bin");
    if !cli.is_file() || !model.is_file() {
        return Ok(None);
    }
    let digest: String =
        c.query_row("SELECT digest FROM files WHERE work=?", [key], |r| r.get(0))?;
    let folder = root.join("prepared");
    fs::create_dir_all(&folder)?;
    let tmp = folder.join(id());
    let wav = tmp.with_extension("wav");
    let srt = tmp.with_extension("srt");
    let output = folder.join(format!("{digest}-speech.srt"));
    let track = excerpt.map(|r|r.2).unwrap_or_else(|| japanese(streams, "audio").unwrap_or(0) as u64);
    let result = (|| -> Result<String> {
        let mut convert=media::cmd("ffmpeg");
        convert.args(["-nostdin", "-v", "error"]);
        if let Some((s,e,_))=excerpt { convert.args(["-ss",&s.to_string(),"-t",&(e-s).to_string()]); }
        let ff=convert.arg("-i").arg(path)
            .args([
                "-map",
                &format!("0:a:{track}"),
                "-vn",
                "-ac",
                "1",
                "-ar",
                "16000",
                "-c:a",
                "pcm_s16le",
            ])
            .arg(&wav)
            .output()?;
        ensure!(
            ff.status.success(),
            "Não foi possível preparar a fala japonesa."
        );
        for cpu in [false, true]
            .into_iter()
            .filter(|cpu| *cpu || accelerator::enabled(c))
        {
            let mut proc = media::cmd(cli.to_str().context("Caminho do Whisper inválido")?);
            proc.current_dir(&engine)
                .args(["-l", "ja", "-t", "4", "-m"])
                .arg(&model)
                .arg("-f")
                .arg(&wav)
                .args(["-osrt", "-of"])
                .arg(&tmp);
            if cpu {
                proc.arg("-ng");
            }
            let res = proc.output()?;
            if res.status.success() && srt.is_file() {
                let data = media::timed_text(&srt)?;
                ensure!(data.contains("-->"), "Nenhuma fala detectada");
                if excerpt.is_none() { fs::rename(&srt, &output)?; }
                return Ok(data);
            }
        }
        bail!("Falha no Whisper local. Confira o modelo e as bibliotecas da CPU.")
    })();
    let _ = fs::remove_file(wav);
    let _ = fs::remove_file(srt);
    result.map(Some)
}
