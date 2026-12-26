use super::*;
use rusqlite::OptionalExtension;
use sha2::{Digest, Sha256};
use std::{fs, path::Component};

struct Bank {
    db: Connection,
    folder: PathBuf,
    embedded: bool,
}
fn open(path: &str) -> Result<Bank> {
    let f = media::verify_file(path, &["db", "sqlite", "sqlite3"])?;
    let db = Connection::open_with_flags(&f, rusqlite::OpenFlags::SQLITE_OPEN_READ_ONLY)?;
    db.execute_batch("PRAGMA trusted_schema=OFF;PRAGMA query_only=ON;")?;
    let embedded = db
        .prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='android'")?
        .exists([])?;
    let sql = if embedded {
        "SELECT e.expression,e.reading,a.data FROM entries e JOIN android a ON a.source=e.source AND a.file=e.file LIMIT 0"
    } else {
        "SELECT expression,reading,source,file,display FROM entries LIMIT 0"
    };
    db.prepare(sql)
        .context("Escolha o entries.db do Local Audio ou um android.db compatível.")?;
    let folder = f
        .parent()
        .context("Pasta de pronúncia ausente")?
        .canonicalize()?;
    Ok(Bank {
        db,
        folder,
        embedded,
    })
}

pub fn setup(c: &Connection, path: &str) -> Result<Value> {
    if !path.is_empty() {
        open(path)?;
    }
    c.execute(
        "INSERT OR REPLACE INTO settings VALUES('pronunciation',?)",
        [path],
    )?;
    Ok(json!(true))
}

pub fn detect(c: &Connection) -> Result<Value> {
    let file = PathBuf::from(std::env::var_os("APPDATA").context("Pasta do Windows indisponível")?)
        .join("Anki2")
        .join("addons21")
        .join("1045800357")
        .join("user_files")
        .join("entries.db");
    ensure!(
        file.is_file(),
        "O entries.db do Local Audio não foi encontrado. Escolha o arquivo manualmente."
    );
    setup(c, &file.to_string_lossy())
}

pub fn first_run(c: &Connection) -> Result<()> {
    // An empty setting is an explicit opt-out. Keep custom paths intact.
    if !c
        .prepare("SELECT 1 FROM settings WHERE key='pronunciation'")?
        .exists([])?
    {
        let _ = detect(c);
    }
    Ok(())
}
fn configured(c: &Connection) -> Result<Option<Bank>> {
    let path: Option<String> = c
        .query_row(
            "SELECT value FROM settings WHERE key='pronunciation' AND value<>''",
            [],
            |r| r.get(0),
        )
        .optional()?;
    path.as_deref().map(open).transpose()
}
fn hira(s: &str) -> String {
    s.chars()
        .map(|v| {
            if ('ァ'..='ヶ').contains(&v) {
                char::from_u32(v as u32 - 96).unwrap_or(v)
            } else {
                v
            }
        })
        .collect()
}

fn local_file(root: &Path, source: &str, file: &str) -> Option<PathBuf> {
    if source.is_empty()
        || !source
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')
    {
        return None;
    }
    let path = PathBuf::from(file.replace('\\', "/"));
    if !path
        .components()
        .all(|part| matches!(part, Component::Normal(_)))
        || file.contains(':')
    {
        return None;
    }
    let folder = root.join(format!("{source}_files"));
    let path = folder.join(path).canonicalize().ok()?;
    if !path.starts_with(folder)
        || !path.is_file()
        || !(80..=4_000_000).contains(&path.metadata().ok()?.len())
    {
        return None;
    }
    Some(path)
}
struct Voice {
    id: String,
    source: String,
    display: String,
    file: String,
    local: Option<PathBuf>,
    exact: bool,
    ext: String,
}
impl Bank {
    fn voices(&self, term: &str, reading: &str) -> Result<Vec<Voice>> {
        let kana = hira(reading);
        let query = if self.embedded {
            "SELECT e.source,e.file,e.reading,'' FROM entries e JOIN android a ON a.source=e.source AND a.file=e.file WHERE e.expression=? AND length(a.data) BETWEEN 80 AND 4000000"
        } else {
            "SELECT source,file,reading,coalesce(display,'') FROM entries WHERE expression=? ORDER BY rowid"
        };
        let mut stmt = self.db.prepare(query)?;
        let mut rows = stmt.query([term])?;
        let mut out = Vec::new();
        let mut seen = std::collections::HashSet::new();
        while let Some(r) = rows.next()? {
            let source: String = r.get(0)?;
            let file: String = r.get(1)?;
            let reading: Option<String> = r.get(2)?;
            let given = reading.as_deref().unwrap_or("");
            if !given.is_empty() && hira(given) != kana {
                continue;
            }
            let exact = !given.is_empty()
                || (hira(term) == kana
                    && kana
                        .chars()
                        .all(|v| ('ぁ'..='ゖ').contains(&v) || v == 'ー'));
            let ext = Path::new(&file)
                .extension()
                .and_then(|x| x.to_str())
                .unwrap_or("")
                .to_ascii_lowercase();
            if !study::AUDIO.contains(&ext.as_str()) {
                continue;
            }
            let id = format!("{:x}", Sha256::digest(format!("{source}\0{file}")));
            if !seen.insert(id.clone()) {
                continue;
            }
            let local = if self.embedded {
                None
            } else {
                let Some(path) = local_file(&self.folder, &source, &file) else {
                    continue;
                };
                Some(path)
            };
            out.push(Voice {
                id,
                source,
                file,
                display: r.get(3)?,
                exact,
                ext,
                local,
            });
        }
        out.sort_by_key(|e| {
            (
                !e.exact,
                match e.source.as_str() {
                    "nhk16" => 0,
                    "shinmeikai8" => 1,
                    "daijisen" => 2,
                    "jpod" => 3,
                    "forvo" => 4,
                    _ => 5,
                },
            )
        });
        Ok(out)
    }
    fn data(&self, v: &Voice) -> Result<Vec<u8>> {
        if let Some(p) = &v.local {
            return Ok(fs::read(p)?);
        }
        Ok(self.db.query_row("SELECT data FROM android WHERE source=? AND file=? AND length(data) BETWEEN 80 AND 4000000",params![v.source,v.file],|r|r.get(0))?)
    }
}

pub fn options(c: &Connection, term: &str, reading: &str) -> Result<Value> {
    let Some(bank) = configured(c)? else {
        return Ok(json!([]));
    };
    Ok(Value::Array(
        bank.voices(term, reading)?
            .into_iter()
            .map(|v| json!({"id":v.id,"source":v.source,"display":v.display,"exact":v.exact}))
            .collect(),
    ))
}
// Earlier previews were named only by content digest. Recover a label only
// from an exact match in the current pronunciation bank, never by date.
pub fn preview_names(c:&Connection,files:&std::collections::HashSet<String>)->Result<std::collections::HashMap<String,String>>{
    let mut names=std::collections::HashMap::new();
    if files.is_empty(){return Ok(names)}
    let Some(bank)=configured(c)? else{return Ok(names)};
    let mut terms=c.prepare("SELECT term,reading FROM cards ORDER BY created DESC LIMIT 500")?;
    for pair in terms.query_map([],|r|Ok((r.get::<_,String>(0)?,r.get::<_,String>(1)?)))? {
        let (term,reading)=pair?;
        for v in bank.voices(&term,&reading)?.iter().take(8) {
            let Ok(data)=bank.data(v) else{continue};
            let file=format!("native-{:x}.{}", Sha256::digest(&data),v.ext);
            if files.contains(&file) {
                let title=if reading.is_empty()||reading==term{term.clone()}else{format!("{term} ({reading})")};
                names.insert(file,format!("{title} - {}",v.source));
                if names.len()==files.len(){return Ok(names)}
            }
        }
    }
    Ok(names)
}
pub fn resolve(
    root: &Path,
    c: &Connection,
    term: &str,
    reading: &str,
    id: &str,
) -> Result<Option<String>> {
    let Some(bank) = configured(c)? else {
        return Ok(None);
    };
    for v in bank.voices(term, reading)? {
        // A missing reading (e.g. Forvo) is offered for manual audition only.
        let matches = if id.is_empty() { v.exact } else { v.id == id };
        if !matches {
            continue;
        }
        let Ok(data) = bank.data(&v) else { continue };
        if data.len() < 80 || data.len() > 4_000_000 {
            continue;
        }
        if matches!(v.ext.as_str(), "opus" | "ogg") && !data.starts_with(b"OggS") {
            continue;
        }
        let path=card_media::pronunciation(root,term,reading,&v.source,&v.ext,&data)?;
        return Ok(Some(path.to_string_lossy().into_owned()));
    }
    Ok(None)
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn local_recordings_require_matching_readings_and_stay_inside_the_collection() -> Result<()> {
        let root = std::env::temp_dir().join(uuid::Uuid::new_v4().to_string());
        let c = data::open(&root)?;
        let file = root.join("entries.db");
        let db = Connection::open(&file)?;
        db.execute_batch("CREATE TABLE entries(expression,reading,source,file,display);
            INSERT INTO entries VALUES ('生','なま','nhk16','../escape.mp3',NULL),('生','なま','nhk16','lost.mp3',NULL),
              ('生','き','nhk16','wrong.mp3',NULL),('生',NULL,'forvo','ann.mp3','ann'),('生','ナマ','jpod','media\\use.mp3',NULL),
              ('生','なま','shinmeikai8','first.mp3',NULL);")?;
        for name in [
            "escape.mp3",
            "nhk16_files/wrong.mp3",
            "forvo_files/ann.mp3",
            "jpod_files/media/use.mp3",
            "shinmeikai8_files/first.mp3",
        ] {
            let path = root.join(name);
            fs::create_dir_all(path.parent().unwrap())?;
            fs::write(path, [1u8; 100])?;
        }
        setup(&c, file.to_str().unwrap())?;
        let found = options(&c, "生", "なま")?;
        assert_eq!(found.as_array().unwrap().len(), 3);
        assert_eq!(found[0]["source"], "shinmeikai8");
        assert_eq!(found[2]["exact"], false);
        assert!(resolve(&root, &c, "生", "せい", "")?.is_none());
        assert!(resolve(&root, &c, "生", "なま", text(&found[2], "id"))?.is_some());
        assert!(resolve(&root, &c, "生", "なま", "")?.is_some());
        setup(&c, "")?;
        first_run(&c)?;
        assert!(configured(&c)?.is_none());
        Ok(())
    }
    #[test]
    fn embedded_audio_remains_supported() -> Result<()> {
        let root = std::env::temp_dir().join(uuid::Uuid::new_v4().to_string());
        let c = data::open(&root)?;
        let file = root.join("android.db");
        let db = Connection::open(&file)?;
        db.execute_batch("CREATE TABLE entries(expression,reading,source,file);CREATE TABLE android(source,file,data);
          INSERT INTO entries VALUES ('学校','がっこう','jpod','a.mp3');
          INSERT INTO android VALUES ('jpod','a.mp3',zeroblob(100));")?;
        setup(&c, file.to_str().unwrap())?;
        assert!(resolve(&root, &c, "学校", "ガッコウ", "")?.is_some());
        Ok(())
    }
}

pub(crate) fn mobile_bank(c: &Connection) -> Result<Option<PathBuf>> {
    let Some(bank) = configured(c)? else {return Ok(None)};
    if !bank.embedded {return Ok(None)}
    let path = PathBuf::from(bank.db.path().context("Banco de pronúncia indisponível.")?);
    ensure!(path.file_name().is_some_and(|n|n=="android.db"),"Escolha o arquivo android.db do acervo.");
    Ok(Some(path))
}

// The cloud always carries a self-contained bank. The original database and
// audio directories stay read-only, including installations using Local Audio.
pub(crate) fn drive_bank(c: &Connection) -> Result<Option<(PathBuf, bool)>> {
    let Some(bank) = configured(c)? else {return Ok(None)};
    Ok(Some((PathBuf::from(bank.db.path().context("Banco de pronúncias indisponível.")?), bank.embedded)))
}

pub(crate) fn pack_bank(c: &Connection, output: &Path) -> Result<()> {
    let bank = configured(c)?.context("Banco de pronúncias ausente.")?;
    ensure!(!bank.embedded, "A origem das pronúncias mudou.");
    if output.try_exists()? {
        fs::remove_file(output)?;
    }
    let mut out=Connection::open(output)?;
    let tx=out.transaction()?;
    tx.execute_batch("CREATE TABLE entries(expression TEXT,reading TEXT,source TEXT,file TEXT);
        CREATE TABLE android(source TEXT,file TEXT,data BLOB,PRIMARY KEY(source,file)) WITHOUT ROWID;")?;
    let mut count=0;
    {
        let mut read=bank.db.prepare("SELECT expression,reading,source,file FROM entries ORDER BY rowid")?;
        let mut rows=read.query([])?;
        let mut entry=tx.prepare("INSERT INTO entries VALUES(?,?,?,?)")?;
        let mut audio=tx.prepare("INSERT OR IGNORE INTO android VALUES(?,?,?)")?;
        while let Some(row)=rows.next()? {
            let (source,file)=(row.get::<_,String>(2)?,row.get::<_,String>(3)?);
            let Some(path)=local_file(&bank.folder,&source,&file) else {continue};
            audio.execute(rusqlite::params![source,file,fs::read(path)?])?;
            entry.execute(rusqlite::params![row.get::<_,String>(0)?,row.get::<_,Option<String>>(1)?,source,file])?;
            count+=1;
        }
    }
    ensure!(count>0,"Nenhum áudio encontrado para o banco de pronúncias.");
    tx.execute_batch("CREATE INDEX spelling ON entries(expression)")?;
    tx.commit()?;
    Ok(())
}
