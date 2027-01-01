//! Folder transport for OneDrive and Google Drive. Each installation owns a
//! single manifest. Never open a live database in a replicated folder.
use super::*;
use rusqlite::OptionalExtension;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::{
    collections::{BTreeMap, BTreeSet},
    fs,
    io::{Read, Write},
    sync::Mutex,
};
use uuid::Uuid;
mod account;
pub(super) use account::protect;
mod activity;
mod online;
mod bank;
mod files;
mod lexicon;
mod records;
#[cfg(test)]
mod tests;

static RUN: Mutex<()> = Mutex::new(());
// Saving recovered speech may briefly delay a cloud operation. It must
// never look like a second simultaneous synchronization to the caller.
static MEDIA_COMMIT: Mutex<()> = Mutex::new(());

pub(crate) fn check_remote_voice(root: &Path, example: &str) -> Result<std::sync::MutexGuard<'static, ()>> {
    let lock = MEDIA_COMMIT.lock().unwrap_or_else(|e| e.into_inner());
    if root.join("drive-cache/catalog.json").is_file() {
        let status = online::run(root, &json!({"cmd":"status"}))?;
        let has_voice = status["catalog"].as_array().is_some_and(|items|
            items.iter().any(|item| item["slot"]=="voice" && item["id"]==example));
        ensure!(!has_voice, "Esta frase já tem áudio na nuvem. Sincronize a coleção.");
    }
    Ok(lock)
}
const LIMIT: u64 = 256 << 20;
type Clock = BTreeMap<String, u64>;
#[derive(Clone, Serialize, Deserialize, PartialEq)]
struct Item {
    clock: Clock,
    body: Value,
}
#[derive(Default, Serialize, Deserialize)]
struct Manifest {
    version: u32,
    vault: String,
    device: String,
    cards: BTreeMap<String, Item>,
    examples: BTreeMap<String, Item>,
    reviews: Vec<Value>,
    #[serde(default)]
    cancelled: Vec<Value>,
    works: Vec<Value>,
    attachments: Vec<files::Asset>,
    dictionary: Option<String>,
    #[serde(default)]
    bank: Option<String>,
}
#[derive(Default, Clone, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
struct Config {
    folder: String,
    provider: String,
    vault: String,
    device: String,
    automatic: bool,
    pronunciation: bool,
    voice_bank: bool,
    media: bool,
    dictionaries: bool,
    last: i64,
    report: Value,
}
#[derive(Default, Serialize)]
#[serde(rename_all = "camelCase")]
struct Stats {
    cards: usize,
    examples: usize,
    reviews: usize,
    updated: usize,
    uploaded: usize,
    downloaded: usize,
    dictionaries: usize,
    missing: usize,
    conflicts: Vec<Value>,
    conflict_count: usize,
    warnings: BTreeSet<String>,
    published: usize,
    peers: usize,
}

fn hash(v: &[u8]) -> String {
    format!("{:x}", Sha256::digest(v))
}
fn child(root: &Path, name: &str) -> Result<PathBuf> {
    ensure!(
        name.len() <= 128
            && name
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || b"-_.".contains(&b))
            && !name.starts_with('.'),
        "Nome de arquivo de sincronização inválido."
    );
    let file = root.join(name);
    if file.try_exists()? {
        ensure!(
            !file.is_symlink() && file.canonicalize()?.parent() == Some(root),
            "Arquivo redirecionado na pasta de sincronização."
        );
    }
    Ok(file)
}
fn folder(root: &Path, name: &str) -> Result<PathBuf> {
    let path = child(root, name)?;
    if !path.try_exists()? {
        fs::create_dir(&path)?;
    }
    ensure!(path.is_dir(), "Pasta de sincronização inválida.");
    Ok(path.canonicalize()?)
}
pub(super) fn atomic<F: FnOnce(&mut fs::File) -> Result<()>>(path: &Path, write: F) -> Result<()> {
    let temp = path.with_file_name(format!(".{}.part", Uuid::new_v4()));
    let mut file = fs::File::create_new(&temp)?;
    let result = write(&mut file).and_then(|_| Ok(file.sync_all()?));
    drop(file);
    let result = result.and_then(|_| Ok(fs::rename(&temp, path)?));
    if result.is_err() {
        let _ = fs::remove_file(temp);
    }
    result
}
fn read_small(path: &Path, limit: u64) -> Result<Vec<u8>> {
    let mut data = Vec::new();
    fs::File::open(path)?
        .take(limit + 1)
        .read_to_end(&mut data)?;
    ensure!(
        data.len() as u64 <= limit,
        "Arquivo de sincronização acima do limite."
    );
    Ok(data)
}
fn config(root: &Path) -> Result<Config> {
    let path = root.join("cloud-local.json");
    if !path.try_exists()? {
        return Ok(Config::default());
    }
    Ok(serde_json::from_slice(&read_small(&path, 4 << 20)?)?)
}
fn store(root: &Path, config: &Config) -> Result<()> {
    atomic(&root.join("cloud-local.json"), |f| {
        Ok(serde_json::to_writer(f, config)?)
    })
}
fn container(root: &Path, raw: &str, create: bool) -> Result<PathBuf> {
    let path = Path::new(raw);
    ensure!(
        path.is_absolute() && path.is_dir(),
        "A pasta não está disponível. Confira o aplicativo da nuvem."
    );
    let parent = path.canonicalize()?;
    let profile = root.canonicalize()?;
    ensure!(
        !parent.starts_with(&profile),
        "Escolha uma pasta fora do perfil da Nagi."
    );
    let base = if parent.file_name().is_some_and(|n| n == "Nagi-Sync") {
        parent
    } else if create {
        folder(&parent, "Nagi-Sync")?
    } else {
        child(&parent, "Nagi-Sync")?.canonicalize()?
    };
    ensure!(
        base.is_dir() && !profile.starts_with(&base) && !base.starts_with(&profile),
        "Escolha uma pasta separada dos dados da Nagi."
    );
    Ok(base)
}
fn connect(root: &Path, old: &Config, p: &Value) -> Result<Config> {
    let provider = required(p, "provider")?;
    ensure!(
        matches!(provider, "onedrive" | "google"),
        "Provedor inválido."
    );
    let path = required(p, "folder")?;
    let base = container(root, path, true)?;
    let marker = child(&base, "vault.id")?;
    if !marker.try_exists()? {
        ensure!(
            fs::read_dir(&base)?.next().is_none(),
            "A pasta já contém dados. Aguarde a sincronização de vault.id."
        );
        let mut file = fs::File::create_new(&marker)?;
        file.write_all(Uuid::new_v4().to_string().as_bytes())?;
        file.sync_all()?;
    }
    let vault =
        Uuid::parse_str(std::str::from_utf8(&read_small(&marker, 64)?)?.trim())?.to_string();
    let mut cfg = if old.vault == vault {
        old.clone()
    } else {
        Config::default()
    };
    cfg.folder = path.to_owned();
    cfg.provider = provider.to_owned();
    cfg.vault = vault;
    if cfg.device.is_empty() {
        cfg.device = Uuid::new_v4().to_string();
    }
    cfg.automatic = p["automatic"] == true;
    cfg.voice_bank = p["voiceBank"] == true;
    cfg.pronunciation = p["pronunciation"] == true;
    cfg.media = p["media"] == true;
    cfg.dictionaries = p["dictionaries"] == true;
    store(root, &cfg)?;
    Ok(cfg)
}
fn sync(root: &Path, cfg: &mut Config, choice: &Value) -> Result<()> {
    let base = container(root, &cfg.folder, false)?;
    let marker = child(&base, "vault.id")?;
    ensure!(
        read_small(&marker, 64)? == cfg.vault.as_bytes(),
        "A pasta mudou. Confira a conta antes de reconectar."
    );
    ensure!(
        Uuid::parse_str(&cfg.device).is_ok(),
        "Identificador do aparelho inválido. Reconecte a pasta."
    );
    let devices = folder(&base, "devices")?;
    let own = child(&devices, &format!("{}.json", cfg.device))?;
    let mut stats = Stats::default();
    let mut db = data::open(root)?;
    records::init(&db)?;
    let mut entries = fs::read_dir(&devices)?.collect::<std::io::Result<Vec<_>>>()?;
    entries.sort_by_key(|e| e.file_name());
    let mut attachments = vec![];
    let mut packages = BTreeSet::new();
    let mut banks = BTreeSet::new();
    for entry in entries {
        let name = entry.file_name().to_string_lossy().to_string();
        let Some(id) = name.strip_suffix(".json") else {
            continue;
        };
        if id == cfg.device {
            continue;
        }
        ensure!(
            Uuid::parse_str(id).is_ok(),
            "Cópia em conflito na pasta devices. Confira as versões no provedor."
        );
        let remote: Manifest =
            serde_json::from_slice(&read_small(&child(&devices, &name)?, LIMIT)?).context(
                "Pacote incompleto. Aguarde o provedor terminar de baixar e tente novamente.",
            )?;
        ensure!(
            matches!(remote.version,1|2) && remote.vault == cfg.vault && remote.device == id,
            "Origem incompatível."
        );
        stats.peers += 1;
        records::merge(&mut db, cfg, &remote, &mut stats, choice)?;
        if cfg.media || cfg.pronunciation {
            attachments.push(remote.attachments);
        }
        if cfg.voice_bank
            && let Some(key) = remote.bank
        {
            banks.insert(key);
        }
        if cfg.dictionaries
            && let Some(key) = remote.dictionary
        {
            packages.insert(key);
        }
    }
    // Optional data can arrive out of order or be unavailable offline. Never
    // let an incomplete attachment cancel the exchange of cards and reviews.
    let mut local = records::snapshot(&mut db, cfg)?;
    stats.published = local.cards.len();
    if cfg.media || cfg.pronunciation {
        for list in attachments {
            if let Err(e) = files::receive(root, &base, &mut db, cfg, &list, &mut stats) {
                stats
                    .warnings
                    .insert(format!("Recebimento de anexos pendente. {e}"));
            }
        }
        match files::send(root, &base, &db, cfg, &mut stats) {
            Ok(files) => local.attachments = files,
            Err(e) => {
                stats
                    .warnings
                    .insert(format!("Envio de anexos pendente. {e}"));
            }
        }
    }
    if cfg.dictionaries {
        for key in packages {
            if let Err(e) = lexicon::receive(root, &base, &key, &mut stats) {
                stats
                    .warnings
                    .insert(format!("Recebimento de dicionários pendente. {e}"));
            }
        }
        match lexicon::send(root, &base) {
            Ok(pack) => local.dictionary = pack,
            Err(e) => {
                stats
                    .warnings
                    .insert(format!("Envio de dicionários pendente. {e}"));
            }
        }
    }
    if cfg.voice_bank {
        match bank::exchange(root, &base, &db, banks) {
            Ok(value) => local.bank = value,
            Err(e) => {
                stats
                    .warnings
                    .insert(format!("Banco de pronúncias pendente. {e}"));
            }
        }
    }
    let bytes = serde_json::to_vec(&local)?;
    ensure!(
        bytes.len() as u64 <= LIMIT,
        "A coleção excede 256 MiB de texto por dispositivo."
    );
    if !own.try_exists()? || read_small(&own, LIMIT)? != bytes {
        atomic(&own, |file| Ok(file.write_all(&bytes)?))?;
    }
    cfg.last = stamp();
    stats.warnings = stats
        .warnings
        .into_iter()
        .take(12)
        .map(|v| v.chars().take(350).collect())
        .collect();
    cfg.report = serde_json::to_value(stats)?;
    store(root, cfg)
}
pub fn run(root: &Path, p: &Value) -> Result<Value> {
    let op = text(p, "op");
    if op == "status" {
        return Ok(serde_json::to_value(config(root)?)?);
    }
    let _lock = RUN
        .try_lock()
        .map_err(|_| anyhow::anyhow!("Uma sincronização já está em andamento."))?;
    let _media = MEDIA_COMMIT.lock().unwrap_or_else(|e| e.into_inner());
    if op=="drive" {return online::run(root,p);}
    let mut cfg = config(root)?;
    match op {
        "save" => cfg = connect(root, &cfg, p)?,
        "disconnect" => {
            cfg.automatic = false;
            cfg.voice_bank = false;
            cfg.pronunciation = false;
            cfg.media = false;
            cfg.dictionaries = false;
            cfg.folder.clear();
            cfg.report = Value::Null;
            cfg.last = 0;
            store(root, &cfg)?;
        }
        "sync" => {
            ensure!(
                !cfg.folder.is_empty(),
                "Conecte uma pasta antes de sincronizar."
            );
            if p["automatic"] != true || cfg.automatic {
                sync(root, &mut cfg, &p["choice"])?
            }
        }
        _ => bail!("Operação de sincronização inválida."),
    }
    Ok(serde_json::to_value(cfg)?)
}
