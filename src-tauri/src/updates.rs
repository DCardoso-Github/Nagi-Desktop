//! Windows releases. The webview can request a version, never a path,
//! command, download URL or trusted checksum.
use super::*;
use sha2::{Digest, Sha256};
use std::{fs, io, sync::Mutex};

const LATEST: &str = "https://api.github.com/repos/DaviCardosoProf/Nagi-Desktop/releases/latest";
const DOWNLOADS: &str = "https://github.com/DaviCardosoProf/Nagi-Desktop/releases/download";
const CURRENT: &str = env!("CARGO_PKG_VERSION");
static UPDATE: Mutex<()> = Mutex::new(());

fn version(s: &str) -> Result<[u32; 3]> {
    let mut parts = s.split('.');
    let mut numbers = [0; 3];
    for slot in &mut numbers {
        let field = parts.next().context("Versão incompleta.")?;
        *slot = field.parse().context("Versão inválida.")?;
        ensure!(slot.to_string() == field, "Versão inválida.");
    }
    ensure!(parts.next().is_none(), "É necessária uma versão estável.");
    Ok(numbers)
}

struct Release {
    number: String,
    name: String,
    url: String,
    size: u64,
    hash: String,
}

fn release(doc: &Value, current: &str) -> Result<Option<Release>> {
    ensure!(doc["draft"] == false && doc["prerelease"] == false, "Versão não publicada.");
    let tag = required(doc, "tag_name")?;
    let number = tag.strip_prefix('v').context("Versão sem identificação.")?;
    if version(number)? <= version(current)? { return Ok(None); }
    let name = format!("Nagi-Desktop-{number}-x64-setup.exe");
    let url = format!("{DOWNLOADS}/{tag}/{name}");
    let asset = doc["assets"].as_array().context("Versão incompleta.")?
        .iter().find(|a| text(a, "name") == name && text(a,"state") == "uploaded")
        .context("O instalador para Windows ainda não está disponível.")?;
    ensure!(text(asset, "browser_download_url") == url, "Origem do instalador inválida.");
    let size = asset["size"].as_u64().context("Tamanho desconhecido.")?;
    ensure!((1..=1_073_741_824).contains(&size), "Tamanho do instalador inválido.");
    let hash = text(asset, "digest").strip_prefix("sha256:")
        .context("O GitHub ainda não publicou a soma SHA-256.")?;
    ensure!(hash.len() == 64 && hash.bytes().all(|c| c.is_ascii_hexdigit()), "SHA-256 inválido.");
    Ok(Some(Release { number: number.into(), name, url, size, hash: hash.to_ascii_lowercase() }))
}

fn curl() -> Result<std::process::Command> {
    let exe = PathBuf::from(std::env::var_os("SystemRoot").context("Windows indisponível.")?)
        .join("System32/curl.exe");
    let mut command = media::cmd(exe.to_str().context("Caminho inválido.")?);
    command.args(["-q","--fail","--silent","--show-error","--proto","=https",
        "--proto-redir","=https","--connect-timeout","15","--user-agent","Nagi-Desktop",
        "--globoff"]);
    Ok(command)
}

fn verify(path: &Path, asset: &Release) -> Result<()> {
    let mut file = fs::File::open(path)?;
    ensure!(file.metadata()?.len() == asset.size, "Download incompleto.");
    let mut hash = Sha256::new();
    io::copy(&mut file, &mut hash)?;
    ensure!(format!("{:x}", hash.finalize()) == asset.hash, "Falha na verificação SHA-256. O instalador foi rejeitado.");
    Ok(())
}

fn ready(app: &tauri::AppHandle, root: &Path) -> Result<()> {
    ensure!(app.webview_windows().keys().all(|k| k == "main"), "Feche as janelas de leitura antes de instalar.");
    let db = data::open(root)?;
    let running = db.prepare("SELECT 1 FROM jobs WHERE state='running' LIMIT 1")?.exists([])?;
    ensure!(!running, "Aguarde o processamento ou pause a fila antes de instalar.");
    Ok(())
}

pub fn run(app: &tauri::AppHandle, root: &Path, p: &Value) -> Result<Value> {
    let _guard = UPDATE.try_lock().map_err(|_| anyhow::anyhow!("Atualização em andamento."))?;
    let op = required(p, "op")?;
    ensure!(matches!(op,"check"|"prepare"|"install"), "Operação inválida.");
    let response = curl()?.args(["--max-time","30","--max-filesize","2000000","--url",LATEST])
        .output().context("Não foi possível consultar o GitHub.")?;
    ensure!(response.status.success(), "GitHub indisponível. Confira a conexão ou tente novamente mais tarde.");
    let doc: Value = serde_json::from_slice(&response.stdout)?;
    let Some(asset) = release(&doc, CURRENT)? else {
        return Ok(json!({"current":CURRENT}));
    };
    let info = |downloaded: bool| json!({"current":CURRENT,"version":asset.number,
        "size":asset.size, "notes":text(&doc,"body").chars().take(2500).collect::<String>(),
        "digest":asset.hash,"downloaded":downloaded});
    let dir = root.join("atualizacoes");
    if op == "check" {
        return Ok(info(verify(&dir.join(&asset.name), &asset).is_ok()));
    }
    if op == "install" {
        ensure!(text(p,"version") == asset.number && text(p,"digest") == asset.hash,
            "A versão mudou. Verifique as atualizações novamente.");
        ready(app,root)?;
    }
    fs::create_dir_all(&dir)?;
    let target = dir.join(&asset.name);
    if verify(&target,&asset).is_err() {
        let partial = dir.join(format!("{}.part",uuid::Uuid::new_v4()));
        let fetch = || -> Result<()> {
            let ok = curl()?.args(["--location","--max-redirs","5","--max-time","1200",
                "--retry","2","--max-filesize",&asset.size.to_string(),"--output"])
                .arg(&partial).arg("--url").arg(&asset.url).status()?;
            ensure!(ok.success(), "Não foi possível baixar a atualização. Tente novamente.");
            verify(&partial, &asset)?;
            fs::rename(&partial,&target)?;
            Ok(())
        };
        if let Err(error) = fetch() {
            let _ = fs::remove_file(&partial);
            return Err(error);
        }
    }
    // The background operation may download, but only an explicit install can exit Nagi.
    if op == "prepare" { return Ok(info(true)); }
    ready(app,root)?;
    verify(&target,&asset)?;
    std::process::Command::new(&target).current_dir(&dir)
        .args(["/P", "/UPDATE", "/R"]).spawn()
        .context("Não foi possível abrir o instalador. Confira as permissões do Windows.")?;
    app.exit(0);
    Ok(json!(true))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn follows_desktop_release_after_transfer() -> Result<()> {
        assert_eq!(LATEST, "https://api.github.com/repos/DaviCardosoProf/Nagi-Desktop/releases/latest");
        let mut doc = json!({"tag_name":"v0.33.1","prerelease":false,"draft":false,"assets":[{
            "name":"Nagi-Desktop-0.33.1-x64-setup.exe","state":"uploaded","size":3,
            "browser_download_url":"https://github.com/DaviCardosoProf/Nagi-Desktop/releases/download/v0.33.1/Nagi-Desktop-0.33.1-x64-setup.exe",
            "digest":format!("sha256:{:x}",Sha256::digest(b"abc"))
        }]});
        assert_eq!(release(&doc, "0.33.0")?.unwrap().number,"0.33.1");
        assert!(release(&doc, "0.33.1")?.is_none());
        doc["assets"][0]["browser_download_url"]=json!("https://github.com/another-owner/Nagi-Desktop/releases/download/v0.33.1/Nagi-Desktop-0.33.1-x64-setup.exe");
        assert!(release(&doc, "0.33.0").is_err());
        Ok(())
    }
    #[test]
    fn only_use_newer_stable_windows_assets_from_the_same_repo() -> Result<()> {
        let tag = "v0.23.0";
        let name = "Nagi-Desktop-0.23.0-x64-setup.exe";
        let mut doc = json!({"tag_name":tag,"prerelease":false,"draft":false,"assets":[{
            "name":name,"size":3,"state":"uploaded","browser_download_url":format!("{DOWNLOADS}/{tag}/{name}"),
            "digest":format!("sha256:{:x}", Sha256::digest(b"abc"))
        }]});
        assert!(release(&doc,"0.23.0")?.is_none());
        assert!(release(&doc,"0.100.0")?.is_none());
        let asset = release(&doc,"0.9.9")?.unwrap();
        let file = std::env::temp_dir().join(uuid::Uuid::new_v4().to_string());
        fs::write(&file,b"abc")?;
        verify(&file,&asset)?;
        fs::write(&file,b"bad")?;
        assert!(verify(&file,&asset).is_err());
        fs::remove_file(file)?;
        for bad in ["v0.2", "v1.0.0-beta", "v1.2.3/other", "v01.2.3"] {
            let mut copy = doc.clone();
            copy["tag_name"] = json!(bad);
            assert!(release(&copy,"0.1.0").is_err());
        }
        doc["prerelease"] = json!(true);
        assert!(release(&doc,"0.1.0").is_err());
        doc["prerelease"] = json!(false);
        doc["assets"][0]["digest"] = Value::Null;
        assert!(release(&doc,"0.1.0").is_err());
        doc["assets"][0]["digest"] = json!(format!("sha256:{}", asset.hash));
        doc["assets"][0]["browser_download_url"] = json!("https://example.org/fake.exe");
        assert!(release(&doc,"0.1.0").is_err());
        Ok(())
    }
}
