use super::*;
use std::io::{Seek, SeekFrom};
const CHUNK: u64 = 4 << 20;
fn cache(root: &Path) -> Result<PathBuf> {
    folder(&root.canonicalize()?, "drive-cache")
}
fn partial(root: &Path, key: &str) -> Result<PathBuf> {
    child(&cache(root)?, &format!("{}.part", hash(key.as_bytes())))
}
fn block(path: &Path, index: u64) -> Result<Vec<u8>> {
    ensure!(index < 16384, "Bloco inválido.");
    let mut file = fs::File::open(path)?;
    file.seek(SeekFrom::Start(index * CHUNK))?;
    let mut buf = Vec::new();
    file.take(CHUNK).read_to_end(&mut buf)?;
    ensure!(!buf.is_empty(), "Arquivo incompleto.");
    Ok(buf)
}
fn file_stamp(path: &Path) -> Result<String> {
    let meta = path.metadata()?;
    let time = meta
        .modified()?
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap_or_default();
    Ok(format!("{}:{}", meta.len(), time.as_millis()))
}
fn local(root: &Path, wanted: Option<&str>) -> Result<Vec<(Value, PathBuf)>> {
    let c = data::open(root)?;
    let mut result = vec![];
    let mut q=c.prepare("SELECT * FROM (SELECT id,term,'Pronúncia','word',word_audio FROM cards WHERE word_audio<>'' AND id NOT IN (SELECT card FROM card_trash)
      UNION ALL SELECT e.id,c.term,'Frase','voice',e.voice FROM examples e JOIN cards c ON c.id=e.card WHERE e.voice<>'' AND e.card NOT IN (SELECT card FROM card_trash)
      UNION ALL SELECT e.id,c.term,'Imagem','image',e.image FROM examples e JOIN cards c ON c.id=e.card WHERE e.image<>'' AND e.card NOT IN (SELECT card FROM card_trash)) WHERE ?1 IS NULL OR id=?1")?;
    let mut cursor = q.query([wanted.and_then(|s| s.split_once(':')).map(|pair| pair.1)])?;
    while let Some(r) = cursor.next()? {
        let path = PathBuf::from(r.get::<_, String>(4)?);
        let slot = r.get::<_, String>(3)?;
        if !path.is_file()
            || path.metadata()?.len() == 0
            || (matches!(slot.as_str(), "image" | "word" | "voice")
                && card_media::relative(root, &path).is_err())
        {
            continue;
        }
        result.push((json!({"id":r.get::<_,String>(0)?,"title":r.get::<_,String>(1)?,"kind":r.get::<_,String>(2)?,"slot":slot,"size":path.metadata()?.len(),"stamp":file_stamp(&path)?}),path));
    }
    if wanted.is_none_or(|k| k == "bank:pronunciation") {
        if let Some((path, embedded)) = pronunciation::drive_bank(&c)? {
            result.push((json!({"id":"pronunciation","slot":"bank","kind":"Áudio","title":"Banco de pronúncias","size":path.metadata()?.len(),"stamp":file_stamp(&path)?, "embedded":embedded}),path));
        }
    }
    if wanted.is_some_and(|k| !k.starts_with("dictionary:")) {
        return Ok(result);
    }
    let lex = dict::db(root)?;
    if wanted.is_none() {
        let mut removed = lex.prepare("SELECT title FROM removed_packages")?;
        for id in removed.query_map([], |r| r.get::<_, String>(0))? {
            result.push((json!({"slot":"removed","id":id?}), PathBuf::new()));
        }
    }
    let dictionaries = dict::list(&lex)?;
    for row in dictionaries
        .as_array()
        .context("Lista de dicionários inválida.")?
    {
        let name = required(row, "title")?;
        result.push((
            json!({"id":name,"title":name,"slot":"dictionary","kind":"Dicionário","enabled":row["enabled"],"stamp":format!("{}:{}",row["imported"].as_i64().unwrap_or(0),row["entries"].as_i64().unwrap_or(0))}),
            child(&cache(root)?, "package.gz")?,
        ));
    }
    Ok(result)
}
fn key(a: &Value) -> String {
    format!("{}:{}", text(a, "slot"), text(a, "id"))
}
fn prepare(root: &Path, key_name: &str) -> Result<Value> {
    let (item, path) = local(root, Some(key_name))?
        .into_iter()
        .find(|(a, _)| key(a) == key_name)
        .context("Item ausente.")?;
    let path = if item["slot"] == "bank" && item["embedded"] == false {
        let output = child(&cache(root)?, "portable.db")?;
        pronunciation::pack_bank(&data::open(root)?, &output)?;
        output
    } else {
        path
    };
    let ext = if item["slot"] == "bank" {
        "db".to_owned()
    } else {
        path.extension()
            .and_then(|e| e.to_str())
            .context("Extensão ausente.")?
            .to_ascii_lowercase()
    };
    ensure!(
        supported(text(&item, "slot"), &ext),
        "Este formato ainda não pode ser enviado."
    );
    if item["slot"] == "dictionary" {
        lexicon::portable(root, required(&item, "title")?, &path)?;
    }
    let size = path.metadata()?.len();
    atomic(&child(&cache(root)?, "source.json")?, |out| {
        Ok(serde_json::to_writer(
            out,
            &json!({"key":key_name,"path":path,"size":size}),
        )?)
    })?;
    Ok(json!({"size":size,"ext":ext}))
}
fn supported(slot: &str, ext: &str) -> bool {
    match slot {
        "dictionary" => ext == "gz",
        "bank" => ext == "db",
        "word" | "voice" => matches!(
            ext,
            "mp3" | "wav" | "ogg" | "opus" | "m4a" | "m4b" | "aac" | "webm" | "flac" | "oga"
        ),
        "image" => matches!(ext, "png" | "jpg" | "jpeg" | "webp" | "gif" | "avif"),
        _ => false,
    }
}
pub(super) fn source(root: &Path, p: &Value) -> Result<Vec<u8>> {
    let prepared: Value =
        serde_json::from_slice(&read_small(&child(&cache(root)?, "source.json")?, 65536)?)?;
    let path = Path::new(required(&prepared, "path")?);
    ensure!(
        matches!(
            required(p, "key")?.split(':').next(),
            Some("voice" | "word" | "image" | "bank" | "dictionary")
        ),
        "Arquivo exclusivo da rede local."
    );
    ensure!(
        required(p, "key")? == prepared["key"] && path.metadata()?.len() == prepared["size"],
        "O arquivo de origem mudou."
    );
    let data = block(path, p["index"].as_u64().context("Bloco ausente.")?)?;
    if !p["sha"].is_null() {
        ensure!(hash(&data) == p["sha"], "Bloco alterado durante o envio.");
    }
    Ok(data)
}
pub(super) fn write(root: &Path, p: &Value, data: &[u8]) -> Result<()> {
    let i = p["index"].as_u64().context("Bloco ausente.")?;
    ensure!(
        i < 16384 && hash(data) == p["sha"],
        "Bloco incompleto. Repita o download."
    );
    let file = partial(root, required(p, "key")?)?;
    let mut out = fs::OpenOptions::new()
        .write(true)
        .truncate(false)
        .create(true)
        .open(file)?;
    ensure!(out.metadata()?.len() >= i * CHUNK, "Sequência inválida.");
    out.seek(SeekFrom::Start(i * CHUNK))?;
    out.write_all(data)?;
    out.set_len(i * CHUNK + data.len() as u64)?;
    Ok(())
}
// Some Windows volumes disallow hard links. Keep the verified download
// available for retry until the receiver has committed its copy.
fn stage(src: &Path, dest: &Path) -> Result<()> {
    if fs::hard_link(src, dest).is_ok() {
        return Ok(());
    }
    let mut input = fs::File::open(src)?;
    let mut out = fs::OpenOptions::new().write(true).create_new(true).open(dest)?;
    if let Err(error) = std::io::copy(&mut input, &mut out).and_then(|_| out.sync_all()) {
        drop(out);
        let _ = fs::remove_file(dest);
        return Err(error.into());
    }
    Ok(())
}
fn finish(root: &Path, item: &Value) -> Result<Value> {
    let base = cache(root)?;
    let src = partial(root, &key(item))?;
    let id = required(item, "id")?;
    let slot = required(item, "slot")?;
    let ext = required(item, "ext")?;
    ensure!(
        supported(slot, ext) && item["size"] == src.metadata()?.len(),
        "Formato ou tamanho incompatível."
    );
    let mut c = data::open(root)?;
    let outcome = (|| -> Result<()> {
        match slot {
            "dictionary" => lexicon::install(root, &src, id)?,
            "bank" => {
                let digest = library::fingerprint(&src)?;
                let voice = child(&folder(&base, "voices")?, &format!("{digest}.db"))?;
                if !voice.exists() {
                    stage(&src, &voice)?;
                }
                let r = bank::exchange(root, &base, &c, BTreeSet::from([digest]));
                let _ = fs::remove_file(voice);
                r?;
            }
            "word" | "image" | "voice" => {
                let name = format!("{}.{ext}", library::fingerprint(&src)?);
                let file = child(&folder(&base, "assets")?, &name)?;
                if !file.exists() {
                    stage(&src, &file)?;
                }
                let list = vec![serde_json::from_value(
                    json!({"key":name,"id":id,"slot":slot,"synth":0}),
                )?];
                let r = files::receive(
                    root,
                    &base,
                    &mut c,
                    &Config {
                        media: true,
                        pronunciation: true,
                        ..Default::default()
                    },
                    &list,
                    &mut Stats::default(),
                );
                let _ = fs::remove_file(file);
                r?;
            }
            _ => bail!("Arquivos de obras são exclusivos da rede local."),
        }
        Ok(())
    })();
    outcome?;
    let _ = fs::remove_file(src);
    Ok(json!(true))
}
fn exchange(root: &Path, p: &Value) -> Result<Value> {
    let state = account::status(root)?;
    ensure!(required(p, "device")? == state["device"], "A conta mudou.");
    let cfg = Config {
        device: required(p, "device")?.into(),
        vault: required(p, "vault")?.into(),
        ..Default::default()
    };
    let mut db = data::open(root)?;
    records::init(&db)?;
    let mut stats = Stats::default();
    for v in p["peers"].as_array().context("Lista ausente.")? {
        let doc: Manifest = serde_json::from_value(v.clone())?;
        ensure!(
            matches!(doc.version,1|2) && doc.vault == cfg.vault && Uuid::parse_str(&doc.device).is_ok(),
            "Coleção inválida."
        );
        records::merge(&mut db, &cfg, &doc, &mut stats, &p["choices"])?;
        activity::receive(&mut db, v)?;
    }
    let mut mine = serde_json::to_value(records::snapshot(&mut db, &cfg)?)?;
    activity::publish(&db, &mut mine)?;
    atomic(&child(&cache(root)?, "report.json")?, |f| {
        Ok(serde_json::to_writer(f, &stats)?)
    })?;
    Ok(mine)
}

fn apply_preferences(root: &Path, p: &Value) -> Result<()> {
    let Some(states) = p["states"].as_array() else {
        return Ok(());
    };
    let mut db = dict::db(root)?;
    let list = dict::list(&db)?;
    let current = list.as_array().context("Dicionários indisponíveis.")?;
    let mut rows = current.clone();
    let baseline = p["baseline"].as_array().context("Preferências ausentes.")?;
    let original = |title: &str| baseline.iter().find(|r| r["title"] == title);
    let order = p["order"].as_array().context("Ordem ausente.")?;
    let installed: Vec<_> = rows
        .iter()
        .filter(|r| original(text(r, "title")).is_some())
        .map(|r| &r["title"])
        .collect();
    // Do not undo a local edit made during a potentially long upload.
    if installed
        .iter()
        .copied()
        .eq(baseline.iter().map(|r| &r["title"]))
    {
        rows.sort_by_key(|r| {
            order
                .iter()
                .position(|name| *name == r["title"])
                .unwrap_or(usize::MAX)
        });
    }
    for r in &mut rows {
        let title = text(r, "title");
        if original(title).is_some_and(|old| old["enabled"] != (r["enabled"] != 0)) {
            continue;
        }
        if let Some(flag) = states
            .iter()
            .find(|s| s["title"] == title)
            .and_then(|s| s["enabled"].as_bool())
        {
            r["enabled"] = json!(i64::from(flag));
        }
    }
    if &rows != current {
        dict::configure(&mut db, &json!({"items":rows}))?;
    }
    Ok(())
}

pub(super) fn run(root: &Path, p: &Value) -> Result<Value> {
    let dir = cache(root)?;
    let index = child(&dir, "catalog.json")?;
    match required(p, "cmd")? {
        "status" => {
            let mut a = account::status(root)?;
            if index.exists() && a["provider"].is_string() {
                let data: Value = serde_json::from_slice(&read_small(&index, LIMIT)?)?;
                if a["device"] == data["device"] {
                    a["catalog"] = data["catalog"].clone();
                    a["last"] = data["last"].clone();
                }
            }
            let report = child(&dir, "report.json")?;
            if report.exists() && a["provider"].is_string() {
                a["report"] = serde_json::from_slice(&read_small(&report, 1 << 20)?)?;
            }
            Ok(a)
        }
        "login" => account::login(root, required(p, "provider")?),
        "logout" => {
            let file = root.join("drive-account.dat");
            if file.exists() {
                fs::remove_file(file)?;
            }
            Ok(json!(true))
        }
        "http" => account::http(root, p),
        "review" => {
            let db = data::open(root)?;
            let raw = db
                .query_row(
                    "SELECT value FROM settings WHERE key='review.schedule'",
                    [],
                    |r| r.get::<_, String>(0),
                )
                .optional()?;
            Ok(json!(raw.unwrap_or_default()))
        }
        "exchange" => exchange(root, p),
        "sources" => Ok(Value::Array(
            local(root, None)?.into_iter().map(|v| v.0).collect(),
        )),
        "prepare" => prepare(root, required(p, "key")?),
        "release" => {
            for name in ["source.json", "package.gz", "portable.db"] {
                let _ = fs::remove_file(child(&dir, name)?);
            }
            Ok(json!(true))
        }
        "digest" => Ok(json!({"sha":hash(&source(root,p)?)})),
        "cached" => Ok(json!(block(
            &partial(root, required(p, "key")?)?,
            p["index"].as_u64().unwrap_or(16384)
        )
        .is_ok_and(|b| hash(&b) == p["sha"]))),
        "finish" => {
            let result = finish(root, &p["item"])?;
            if p["item"]["slot"] == "dictionary" {
                apply_preferences(root, p)?;
            }
            Ok(result)
        }
        "commit" => {
            let state = account::status(root)?;
            apply_preferences(root, p)?;
            if p["partial"] == true {
                return Ok(json!(true));
            }
            atomic(&index, |f| {
                Ok(serde_json::to_writer(
                    f,
                    &json!({"catalog":p["catalog"],"device":state["device"],"last":stamp()}),
                )?)
            })?;
            Ok(json!(true))
        }
        _ => bail!("Operação de nuvem inválida."),
    }
}
