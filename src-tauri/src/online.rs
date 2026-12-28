use super::*;
use sha2::{Digest, Sha256};
use tauri::Url;

fn subtitle(raw: &str) -> Result<Url> {
    let u = Url::parse(raw)?;
    ensure!(
        u.scheme() == "https"
            && u.host_str() == Some("jimaku.cc")
            && u.port().is_none()
            && u.username().is_empty()
            && u.password().is_none()
            && u.path().starts_with("/entry/")
            && ["srt", "ass", "vtt"].contains(
                &u.path()
                    .rsplit('.')
                    .next()
                    .unwrap_or("")
                    .to_ascii_lowercase()
                    .as_str()
            ),
        "Escolha uma legenda SRT, ASS ou VTT do Jimaku."
    );
    Ok(u)
}

fn check_key(raw: &str) -> Result<&str> {
    let key = raw.trim();
    ensure!(!key.is_empty() && key.len() < 512 && key.bytes().all(|b| b.is_ascii_graphic()), "Chave inválida.");
    Ok(key)
}

pub fn jimaku(root: &Path, p: &Value) -> Result<Value> {
    use std::io::Write;
    let file = root.join("jimaku-account.dat");
    match required(p, "op")? {
        "jimakuStatus" => Ok(json!({"saved": file.is_file()})),
        "jimakuSave" => {
            let key = check_key(required(p, "key")?)?;
            let bytes = cloud::protect(key.as_bytes(), true)?;
            cloud::atomic(&file, |out| Ok(out.write_all(&bytes)?))?;
            Ok(json!({"saved": true}))
        }
        "jimakuClear" => {
            if file.try_exists()? { std::fs::remove_file(file)?; }
            Ok(json!({"saved": false}))
        }
        "search" | "files" => {
            let mut u = Url::parse("https://jimaku.cc/api/entries/search")?;
            if text(p, "op") == "search" {
                u.query_pairs_mut()
                    .append_pair("query", required(p, "query")?.trim());
            } else {
                let id = p["entry"].as_u64().context("Selecione uma obra")?;
                u.set_path(&format!("/api/entries/{id}/files"));
                if let Some(n) = p["episode"].as_u64().filter(|v| *v > 0) {
                    u.query_pairs_mut().append_pair("episode", &n.to_string());
                }
            }
            let stored;
            let key = if text(p, "key").trim().is_empty() {
                ensure!(file.is_file() && file.metadata()?.len() < 65536, "Informe a chave pessoal do Jimaku.");
                stored = String::from_utf8(cloud::protect(&std::fs::read(file)?, false)?)?;
                check_key(&stored)?
            } else {
                check_key(required(p, "key")?)?
            };
            let data =
                catalog::request_bytes(u.as_str(), None, Some(format!("Authorization: {key}\n")))?;
            let results: Value = serde_json::from_slice(&data)?;
            ensure!(
                results.is_array(),
                "O Jimaku não retornou uma lista. Confira a chave e o limite de consultas."
            );
            Ok(results)
        }
        "preview" => {
            let u = subtitle(required(p, "url")?)?;
            let data = catalog::fetch(u.as_str(), None)?;
            let ext = u.path().rsplit('.').next().unwrap().to_lowercase();
            let key = format!("{:x}", Sha256::digest(&data));
            let dir = root.join("subtitles");
            std::fs::create_dir_all(&dir)?;
            let dest = dir.join(format!("{key}.{ext}"));
            std::fs::write(&dest, data)?;
            let body = media::timed_text(&dest)?;
            Ok(json!({"path":dest,"body":body}))
        }
        _ => bail!("Operação desconhecida"),
    }
}
pub fn bookmark(c: &mut Connection, p: &Value) -> Result<Value> {
    let source = required(p, "site")?;
    ensure!(
        matches!(source, "YouTube" | "Netflix" | "Prime Video" | "Navegador"),
        "Fonte inválida"
    );
    let title = required(p, "title")?;
    let body = required(p, "body")?;
    let external = text(p, "video");
    ensure!(
        external.is_empty()
            || (external.len() == 11
                && external
                    .bytes()
                    .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')),
        "Vídeo inválido"
    );
    let at = p["at"].as_u64().context("Posição inválida")?;
    let seconds = p["seconds"].as_u64().unwrap_or(0);
    ensure!(
        at < 864000 && seconds <= 86400 && title.len() <= 1024 && body.len() <= 8000,
        "Confira o título, a frase e a duração."
    );
    let timestamp = p["stamp"].as_i64().unwrap_or_else(stamp);
    ensure!(
        (1..=stamp() + 300000).contains(&timestamp),
        "Confira o relógio do navegador."
    );
    let stamp = timestamp;
    let work = format!(
        "web-{:x}",
        Sha256::digest(json!([source, title, external]).to_string())
    );
    let id = format!("{work}-{:x}", Sha256::digest(json!([at, body]).to_string()));
    let tx = c.transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)?;
    tx.execute("INSERT OR IGNORE INTO works(id,title,kind,changed,status) VALUES(?,?,'Estudo',?,'Em andamento')",params![work,title,stamp])?;
    let value = json!({"id":id,"work":work,"site":source,"title":title,"video":external,"at":at,"stamp":stamp,"body":body,"seconds":seconds});
    let added = tx.execute(
        "INSERT OR IGNORE INTO settings VALUES(?,?)",
        params![format!("learn:web:{id}"), value.to_string()],
    )?;
    if added == 1 && seconds > 0 {
        tx.execute(
            "INSERT OR IGNORE INTO sessions VALUES(?,?,?,?,?,0)",
            params![
                id,
                work,
                stamp - seconds as i64 * 1000,
                seconds as i64,
                source
            ],
        )?;
    }
    tx.commit()?;
    Ok(json!({"work":work,"added":added}))
}

#[test]
fn online_boundaries() -> Result<()> {
    assert!(subtitle("https://jimaku.cc/entry/13/download/example.ass").is_ok());
    assert!(subtitle("https://jimaku.cc.invalid/entry/13/download/example.ass").is_err());
    assert!(subtitle("file:///entry/123/test.srt").is_err());
    let mut c = Connection::open_in_memory()?;
    c.execute_batch(include_str!("schema.sql"))?;
    let v = json!({"site":"Netflix","title":"Teste","at":4,"seconds":23,"body":"窓が開いている。"});
    assert_eq!(bookmark(&mut c, &v)?["added"], 1);
    assert_eq!(bookmark(&mut c, &v)?["added"], 0);
    assert_eq!(
        rows(&c, "SELECT * FROM sessions", [])?
            .as_array()
            .unwrap()
            .len(),
        1
    );
    Ok(())
}

#[cfg(windows)]
#[test]
fn jimaku_device_key() -> Result<()> {
    let root = std::env::temp_dir().join(format!("nagi-jimaku-{}-{}", std::process::id(), stamp()));
    std::fs::create_dir(&root)?;
    let status = json!({"op":"jimakuStatus"});
    assert_eq!(jimaku(&root, &status)?, json!({"saved": false}));
    assert!(jimaku(&root, &json!({"op":"jimakuSave","key":"ab\ncd"})).is_err());
    for value in ["sample-key-first", "sample-key-next"] {
        jimaku(&root, &json!({"op":"jimakuSave","key":value}))?;
        assert_eq!(jimaku(&root, &status)?, json!({"saved":true}));
        let bytes = std::fs::read(root.join("jimaku-account.dat"))?;
        assert!(!bytes.windows(value.len()).any(|w| w == value.as_bytes()));
        assert_eq!(cloud::protect(&bytes, false)?, value.as_bytes());
    }
    jimaku(&root, &json!({"op":"jimakuClear"}))?;
    assert_eq!(jimaku(&root, &status)?, json!({"saved":false}));
    std::fs::remove_dir(&root)?;
    Ok(())
}
