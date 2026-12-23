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
fn local(root: &Path) -> Result<Vec<(Value, PathBuf)>> {
    let c = data::open(root)?;
    let mut result = vec![];
    let mut q=c.prepare("SELECT id,term,'Pronúncia','word',word_audio FROM cards WHERE word_audio<>'' AND id NOT IN (SELECT card FROM card_trash)
      UNION ALL SELECT e.id,c.term,'Frase','voice',e.voice FROM examples e JOIN cards c ON c.id=e.card WHERE e.voice<>'' AND e.card NOT IN (SELECT card FROM card_trash)
      UNION ALL SELECT e.id,c.term,'Imagem','image',e.image FROM examples e JOIN cards c ON c.id=e.card WHERE e.image<>'' AND e.card NOT IN (SELECT card FROM card_trash)")?;
    let mut cursor = q.query([])?;
    while let Some(r) = cursor.next()? {
        let path = PathBuf::from(r.get::<_, String>(4)?);
        let slot = r.get::<_, String>(3)?;
        if !path.is_file()
            || (matches!(slot.as_str(), "image" | "word" | "voice")
                && card_media::relative(root, &path).is_err())
        {
            continue;
        }
        result.push((json!({"id":r.get::<_,String>(0)?,"title":r.get::<_,String>(1)?,"kind":r.get::<_,String>(2)?,"slot":slot,"size":path.metadata()?.len()}),path));
    }
    if let Ok(Some(path)) = pronunciation::mobile_bank(&c) {
        result.push((json!({"id":"pronunciation","slot":"bank","kind":"Áudio","title":"Banco de pronúncias","size":path.metadata()?.len()}),path));
    }
    let lex = dict::db(root)?;
    let mut query=lex.prepare("SELECT title FROM packages LEFT JOIN preferences USING(title) ORDER BY coalesce(priority,100000),title")?;
    for title in query.query_map([], |r| r.get::<_, String>(0))? {
        let name = title?;
        result.push((
            json!({"id":name,"title":name,"slot":"dictionary","kind":"Dicionário"}),
            child(&cache(root)?, "package.gz")?,
        ));
    }
    Ok(result)
}
fn key(a: &Value) -> String {
    format!("{}:{}", text(a, "slot"), text(a, "id"))
}
fn prepare(root: &Path, key_name: &str) -> Result<Value> {
    let (item, path) = local(root)?
        .into_iter()
        .find(|(a, _)| key(a) == key_name)
        .context("Item ausente.")?;
    let ext = path
        .extension()
        .and_then(|e| e.to_str())
        .context("Extensão ausente.")?
        .to_ascii_lowercase();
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
                    fs::hard_link(&src, &voice)?;
                }
                let r = bank::exchange(root, &base, &c, BTreeSet::from([digest]));
                let _ = fs::remove_file(voice);
                r?;
            }
            "word" | "image" | "voice" => {
                let name = format!("{}.{ext}", library::fingerprint(&src)?);
                let file = child(&folder(&base, "assets")?, &name)?;
                if !file.exists() {
                    fs::hard_link(&src, &file)?;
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
            doc.version == 1 && doc.vault == cfg.vault && Uuid::parse_str(&doc.device).is_ok(),
            "Coleção inválida."
        );
        records::merge(&mut db, &cfg, &doc, &mut stats, &p["choices"])?;
        activity::receive(&mut db, v)?;
    }
    let mut mine = serde_json::to_value(records::snapshot(&mut db, &cfg)?)?;
    activity::publish(&db, &mut mine)?;
    let d = dict::db(root)?;
    let mut q=d.prepare("SELECT title FROM packages LEFT JOIN preferences USING(title) ORDER BY coalesce(priority,100000),title")?;
    let order = q
        .query_map([], |r| r.get::<_, String>(0))?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    mine["order"] = json!(order);
    mine["orderedAt"] = if p["previous"]["order"] == mine["order"] {
        p["previous"]["orderedAt"].clone()
    } else {
        json!(stamp())
    };
    atomic(&child(&cache(root)?, "report.json")?, |f| {
        Ok(serde_json::to_writer(f, &stats)?)
    })?;
    Ok(mine)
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
            local(root)?.into_iter().map(|v| v.0).collect(),
        )),
        "prepare" => prepare(root, required(p, "key")?),
        "release" => {
            for name in ["source.json", "package.gz"] {
                let _ = fs::remove_file(child(&dir, name)?);
            }
            Ok(json!(true))
        }
        "digest" => Ok(json!({"sha":hash(&source(root,p)?)})),
        "cached" => Ok(json!(
            block(
                &partial(root, required(p, "key")?)?,
                p["index"].as_u64().unwrap_or(16384)
            )
            .is_ok_and(|b| hash(&b) == p["sha"])
        )),
        "finish" => finish(root, &p["item"]),
        "commit" => {
            let state = account::status(root)?;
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
