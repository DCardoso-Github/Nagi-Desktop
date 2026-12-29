//! One native transfer at a time. The webview only supplies a BTIH and indices.
//! Downloads are staged outside watched folders and never seed after completion.
use super::*;
use librqbit::{
    AddTorrent, AddTorrentOptions, AddTorrentResponse, DhtSessionConfig, Session, SessionOptions,
};
use std::{
    collections::HashSet,
    fs,
    sync::{Arc, Mutex},
    time::Duration,
};
use tokio::sync::oneshot;

#[derive(Default)]
pub struct Engine(Mutex<Option<Running>>);
struct Running {
    hash: String,
    cancel: Option<oneshot::Sender<()>>,
    progress: Value,
}

fn plain(path: &Path) -> Result<()> {
    if let Ok(m) = fs::symlink_metadata(path) {
        ensure!(!m.is_symlink(), "Atalho na pasta de download.");
        #[cfg(windows)]
        {
            use std::os::windows::fs::MetadataExt;
            ensure!(
                m.file_attributes() & 0x400 == 0,
                "Redirecionamento na pasta de download."
            );
        }
    }
    Ok(())
}

fn safe_file(dir: &Path, path: &Path) -> Result<()> {
    ensure!(
        path.components().count() <= 20 && path.file_name().is_some(),
        "Nome de arquivo inválido."
    );
    let mut p = dir.to_owned();
    for c in path.components() {
        let std::path::Component::Normal(c) = c else {
            bail!("Caminho inválido.")
        };
        let name = c.to_string_lossy();
        let stem = name
            .split('.')
            .next()
            .unwrap_or("")
            .trim()
            .to_ascii_uppercase();
        ensure!(
            !name.ends_with([' ', '.'])
                && !name.contains([':', '/', '\\', '\0'])
                && !matches!(
                    stem.as_str(),
                    "CON" | "PRN" | "NUL" | "AUX" | "CONIN$" | "CONOUT$"
                )
                && !(stem.len() == 4 && (stem.starts_with("LPT") || stem.starts_with("COM"))),
            "Caminho inválido no pacote."
        );
        p.push(c);
        plain(&p)?;
    }
    let ext = extension(path);
    ensure!(
        matches!(
            ext.as_str(),
            "mp4"
                | "webm"
                | "mkv"
                | "pdf"
                | "zip"
                | "cbz"
                | "ass"
                | "srt"
                | "vtt"
                | "ssa"
                | "png"
                | "jpeg"
                | "jpg"
                | "webp"
                | "avif"
                | "bmp"
                | "gif"
                | "txt"
                | "nfo"
                | "sfv"
                | "md5"
                | "cue"
                | "flac"
                | "m4a"
                | "wav"
                | "mp3"
                | "aac"
                | "ogg"
                | "mka"
                | "ttf"
                | "otf"
                | "xml"
                | "log"
                | "smi"
                | "idx"
                | "sub"
                | "sup"
                | "opus"
        ),
        "O pacote contém arquivos incompatíveis. Escolha outro resultado."
    );
    Ok(())
}
fn extension(path: &Path) -> String {
    path.extension()
        .and_then(|s| s.to_str())
        .unwrap_or("")
        .to_ascii_lowercase()
}

fn options() -> SessionOptions {
    SessionOptions {
        disable_upload: true,
        disable_trackers: true,
        disable_local_service_discovery: true,
        dht: Some(DhtSessionConfig {
            persistence: None,
            ..Default::default()
        }),
        peer_limit: Some(48),
        ..Default::default()
    }
}

fn manifest(raw: &str) -> Result<(String, Vec<u8>)> {
    let path = media::verify_file(raw, &["torrent"])?;
    ensure!(
        fs::metadata(&path)?.len() <= 16 * 1024 * 1024,
        "Arquivo torrent muito grande."
    );
    let bytes = fs::read(&path)?;
    let parsed = librqbit::torrent_from_bytes(&bytes)
        .context("Use um arquivo .torrent BitTorrent v1 válido.")?;
    ensure!(
        !parsed.info.data.private,
        "O Nagi usa apenas a rede pública. Torrents privados não são compatíveis."
    );
    Ok((parsed.info_hash.as_string(), bytes))
}

async fn transfer(
    session: &Arc<Session>,
    dir: &Path,
    hash: &str,
    p: &Value,
    engine: &Engine,
    peers: Vec<std::net::SocketAddr>,
) -> Result<Value> {
    let cache = dir.join("manifest.torrent");
    plain(&cache)?;
    let data = dir.join("parts");
    plain(&data)?;
    let output = data
        .to_str()
        .context("Pasta de downloads inválida.")?
        .to_owned();
    let cached = fs::metadata(&cache).is_ok_and(|m| m.len() > 0 && m.len() <= 16 * 1024 * 1024);
    let input = if cached {
        AddTorrent::from_bytes(fs::read(&cache)?)
    } else if let Some(path) = p["source"].as_str() {
        let (id, bytes) = manifest(path)?;
        ensure!(id == hash, "O arquivo torrent foi alterado.");
        AddTorrent::from_bytes(bytes)
    } else {
        AddTorrent::from_url(format!("magnet:?xt=urn:btih:{hash}"))
    };
    let result = tokio::time::timeout(
        Duration::from_secs(120),
        session.add_torrent(
            input,
            Some(AddTorrentOptions {
                output_folder: Some(output.clone()),
                list_only: true,
                disable_trackers: true,
                initial_peers: Some(peers.clone()),
                ..Default::default()
            }),
        ),
    )
    .await
    .context("Sem fontes para os metadados. Tente novamente.")?;
    let AddTorrentResponse::ListOnly(meta) =
        result.context("Falha ao ler os metadados do torrent.")?
    else {
        bail!("Não foi possível listar o pacote.")
    };
    ensure!(
        meta.info_hash.as_string() == hash && meta.torrent_bytes.len() <= 16 * 1024 * 1024,
        "O pacote recebido não confere."
    );
    ensure!(
        !meta.info.info().private,
        "Torrent privado. Escolha um pacote público."
    );
    let mut names = HashSet::new();
    let mut list = Vec::new();
    for (i, f) in meta.info.iter_file_details().enumerate() {
        ensure!(
            i < 4096 && !f.attrs().symlink && f.symlink_path.is_none(),
            "Pacote incompatível."
        );
        if f.attrs().padding {
            continue;
        }
        let path = f.filename.to_pathbuf();
        safe_file(&data, &path)?;
        ensure!(
            names.insert(path.to_string_lossy().to_lowercase()),
            "Nomes de arquivo repetidos no pacote."
        );
        let ext = extension(&path);
        let supported = if p["manga"] == true {
            matches!(ext.as_str(), "zip" | "cbz" | "pdf")
        } else {
            matches!(ext.as_str(), "mkv" | "mp4" | "webm")
        };
        if supported && f.len > 0 {
            list.push(json!({"index":i,"name":path,"size":f.len}));
        }
    }
    ensure!(
        !list.is_empty(),
        "O pacote não tem arquivos compatíveis com o formato escolhido."
    );
    if !cached {
        let tmp = dir.join("pending.meta");
        plain(&tmp)?;
        fs::write(&tmp, &meta.torrent_bytes)?;
        fs::rename(tmp, &cache)?;
    }
    if p["op"] == "inspect" {
        return Ok(json!(list));
    }
    let indices: Vec<usize> = serde_json::from_value(p["indices"].clone())?;
    let chosen: HashSet<_> = indices.iter().copied().collect();
    list.retain(|f| chosen.contains(&(f["index"].as_u64().unwrap() as usize)));
    ensure!(
        !indices.is_empty() && indices.len() == list.len(),
        "Seleção de arquivos inválida."
    );
    let handle = session
        .add_torrent(
            AddTorrent::from_bytes(meta.torrent_bytes),
            Some(AddTorrentOptions {
                output_folder: Some(output),
                only_files: Some(indices),
                overwrite: true,
                disable_trackers: true,
                initial_peers: Some(peers),
                ..Default::default()
            }),
        )
        .await
        .context("Confira o espaço em disco e a pasta de download.")?
        .into_handle()
        .context("Falha ao iniciar o torrent.")?;
    let mut changed = std::time::Instant::now();
    let mut last = 0;
    loop {
        let stats = handle.stats();
        if let Some(error) = stats.error {
            bail!("Erro de transferência · {error}");
        }
        if stats.finished {
            break;
        }
        if stats.progress_bytes != last {
            changed = std::time::Instant::now();
            last = stats.progress_bytes;
        }
        ensure!(
            changed.elapsed() < Duration::from_secs(300),
            "Sem progresso há 5 minutos. Tente novamente quando houver fontes."
        );
        let speed = stats
            .live
            .as_ref()
            .map(|l| l.download_speed.as_bytes())
            .unwrap_or(0);
        if let Some(r) = engine.0.lock().unwrap().as_mut() {
            r.progress = json!({"bytes":stats.progress_bytes,"total":stats.total_bytes,"speed":speed,"checking":stats.live.is_none()});
        }
        tokio::time::sleep(Duration::from_millis(500)).await;
    }
    for file in &mut list {
        let path = data.join(required(file, "name")?);
        plain(&path)?;
        ensure!(
            fs::metadata(&path)?.len() == file["size"].as_u64().unwrap(),
            "O arquivo ainda está incompleto."
        );
        file["path"] = json!(path);
    }
    Ok(json!(list))
}

pub async fn run(app: &tauri::AppHandle, p: &Value) -> Result<Value> {
    let engine = app.state::<Engine>();
    let op = required(p, "op")?;
    if op == "file" {
        return Ok(json!(manifest(required(p, "path")?)?.0));
    }
    let hash = stream::hash(p)?.to_ascii_lowercase();
    let base = app
        .state::<storage::Profile>()
        .config
        .join("download-cache");
    let dir = base.join(&hash);
    let (tx, rx) = oneshot::channel();
    {
        let mut active = engine.0.lock().unwrap();
        if op == "status" || op == "pause" {
            if let Some(r) = active.as_mut().filter(|r| r.hash == hash) {
                if op == "pause" {
                    if let Some(stop) = r.cancel.take() {
                        let _ = stop.send(());
                    }
                }
                return Ok(r.progress.clone());
            }
            return Ok(Value::Null);
        }
        plain(&base)?;
        plain(&dir)?;
        if op == "clear" {
            ensure!(
                active.as_ref().is_none_or(|r| r.hash != hash),
                "Aguarde o fim da transferência."
            );
            if dir.is_dir() {
                fs::remove_dir_all(dir)?;
            }
            return Ok(json!(true));
        }
        ensure!(matches!(op, "inspect" | "download"), "Comando inválido.");
        ensure!(
            active.is_none(),
            "Já existe uma transferência em andamento."
        );
        fs::create_dir_all(&dir)?;
        *active = Some(Running {
            hash: hash.clone(),
            cancel: Some(tx),
            progress: Value::Null,
        });
    }
    let job = async {
        let session = Session::new_with_opts(dir.clone(), options())
            .await
            .context("Não foi possível iniciar o BitTorrent.")?;
        let result = tokio::select! {
            _=rx=>Ok(Value::Null),
            value=transfer(&session,&dir,&hash,p,&engine,vec![])=>value,
        };
        session.stop().await;
        result
    }
    .await;
    *engine.0.lock().unwrap() = None;
    job
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn rejects_unsafe_payloads() {
        for name in [
            "../file.mkv",
            "clip.mkv:app.exe",
            "extra/autorun.exe",
            "CON.mp4",
            "folder/../file.mkv",
            "file.lnk",
        ] {
            assert!(safe_file(Path::new(""), Path::new(name)).is_err(), "{name}");
        }
    }
    #[tokio::test(flavor = "multi_thread", worker_threads = 3)]
    async fn local_swarm_resolves_selects_and_downloads() -> Result<()> {
        let _ = rustls::crypto::aws_lc_rs::default_provider().install_default();
        let root = std::env::temp_dir().join(format!("nagi-bt-{}", uuid::Uuid::new_v4()));
        let src = root.join("source");
        let dst = root.join("receiver");
        fs::create_dir_all(&src)?;
        fs::create_dir_all(&dst)?;
        let contents = vec![39_u8; 1024 * 1024 + 8];
        fs::write(src.join("空 S01E02.mkv"), &contents)?;
        fs::write(src.join("空 S01E01.mkv"), vec![10_u8; 1024 * 512])?;
        let seed = Session::new_with_opts(
            src.clone(),
            SessionOptions {
                disable_upload: false,
                dht: None,
                ipv4_only: true,
                listen: Some(librqbit::ListenerOptions {
                    listen_addr: "127.0.0.1:0".parse()?,
                    ipv4_only: true,
                    ..Default::default()
                }),
                ..options()
            },
        )
        .await?;
        let (meta, upload) = seed
            .create_and_serve_torrent(&src, Default::default())
            .await
            .map_err(|e| anyhow::anyhow!("{e}"))?;
        upload.wait_until_completed().await?;
        let peers = vec![seed.listen_addr().unwrap()];
        let hash = meta.info_hash().as_string();
        let source = root.join("fixture.torrent");
        fs::write(&source, meta.as_bytes()?)?;
        assert_eq!(manifest(source.to_str().unwrap())?.0, hash);
        let client = Session::new_with_opts(
            dst.clone(),
            SessionOptions {
                dht: None,
                ipv4_only: true,
                ..options()
            },
        )
        .await?;
        let engine = Engine::default();
        tokio::time::timeout(Duration::from_secs(35), async {
            let files = transfer(
                &client,
                &dst,
                &hash,
                &json!({"op":"inspect"}),
                &engine,
                peers.clone(),
            )
            .await?;
            let files = files.as_array().unwrap();
            assert_eq!(files.len(), 2);
            let second = files
                .iter()
                .find(|r| text(r, "name").ends_with("E02.mkv"))
                .unwrap();
            let done = transfer(
                &client,
                &dst,
                &hash,
                &json!({"op":"download","indices":[second["index"]]}),
                &engine,
                peers,
            )
            .await?;
            assert_eq!(done.as_array().unwrap().len(), 1);
            assert!(fs::read(required(&done[0], "path")?)? == contents);
            Ok::<_, anyhow::Error>(())
        })
        .await??;
        client.stop().await;
        seed.stop().await;
        fs::remove_dir_all(root)?;
        Ok(())
    }
}
