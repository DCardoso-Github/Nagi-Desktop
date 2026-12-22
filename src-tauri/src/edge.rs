//! A single framed request per Edge process. No web server or app IPC passthrough.
use super::*;
use sha2::{Digest, Sha256};
use std::{
    io::{Read, Write},
    os::windows::process::CommandExt,
    process::Command,
};

const ORIGIN: &str = "chrome-extension://hldielenjehbfpdkillhlbfepcbojmeo/";
const HOST: &str = "local.nagi.immersao";
const REG: &str = r"HKCU\Software\Microsoft\Edge\NativeMessagingHosts\local.nagi.immersao";

pub fn configure(root: &Path, p: &Value) -> Result<Value> {
    if text(p, "op") == "change" {
        let c = Connection::open_with_flags(
            root.join("study.sqlite"),
            rusqlite::OpenFlags::SQLITE_OPEN_READ_ONLY,
        )?;
        let marker: String = c.query_row(
            "SELECT coalesce((SELECT value FROM settings WHERE key='edge-change'),'')",
            [],
            |r| r.get(0),
        )?;
        return Ok(json!(marker));
    }
    ensure!(
        !std::env::args_os().any(|a| a == "--demo"),
        "Abra o Nagi fora da demonstração."
    );
    let exe = std::env::current_exe()?;
    let dir = exe.parent().context("Pasta do Nagi indisponível")?;
    let extension = if dir.join("Extensao-Edge/manifest.json").is_file() {
        dir.join("Extensao-Edge")
    } else {
        dir.join("browser")
    };
    let file = root.join("edge-host.json");
    let mut reg = Command::new("reg.exe");
    reg.creation_flags(0x08000000);
    match required(p, "op")? {
        "enable" => {
            let manifest = json!({"name":HOST,"description":"Nagi","path":exe,"type":"stdio","allowed_origins":[ORIGIN]});
            std::fs::write(&file, serde_json::to_vec_pretty(&manifest)?)?;
            reg.args(["add", REG, "/ve", "/t", "REG_SZ", "/d"])
                .arg(&file)
                .arg("/f");
        }
        "disable" => {
            reg.args(["delete", REG, "/ve", "/f"]);
        }
        _ => bail!("Opção desconhecida"),
    }
    ensure!(
        reg.output()?.status.success(),
        "Não foi possível alterar a conexão com o Edge."
    );
    Ok(json!(extension))
}

pub fn native_message() -> bool {
    let Some(arg) = std::env::args_os().nth(1) else {
        return false;
    };
    if !arg.to_string_lossy().starts_with("chrome-extension://") {
        return false;
    }
    if arg != ORIGIN {
        return true;
    }
    let result = (|| -> Result<Value> {
        let root = PathBuf::from(std::env::var_os("LOCALAPPDATA").context("Perfil indisponível")?)
            .join(HOST);
        let request = read_message(std::io::stdin().lock())?;
        let _access = storage::shared(&root)?;
        dispatch(&storage::resolve(&root)?, &request)
    })();
    let response = match result {
        Ok(data) => json!({"data":data}),
        Err(e) => json!({"error":e.to_string()}),
    };
    let _ = write_message(std::io::stdout().lock(), response);
    true
}

fn read_message(mut reader: impl Read) -> Result<Value> {
    let mut size = [0; 4];
    reader.read_exact(&mut size)?;
    let size = u32::from_le_bytes(size) as usize;
    ensure!((1..=12_500_000).contains(&size), "Mensagem grande demais");
    let mut bytes = vec![0; size];
    reader.read_exact(&mut bytes)?;
    Ok(serde_json::from_slice(&bytes)?)
}
fn write_message(mut writer: impl Write, response: Value) -> Result<()> {
    let mut bytes = serde_json::to_vec(&response)?;
    if bytes.len() >= 1_048_576 {
        bytes = serde_json::to_vec(&json!({"error":"Restrinja a busca."}))?
    }
    writer.write_all(&(bytes.len() as u32).to_le_bytes())?;
    writer.write_all(&bytes)?;
    writer.flush()?;
    Ok(())
}

fn dispatch(root: &Path, p: &Value) -> Result<Value> {
    match required(p, "op")? {
        "ping" => Ok(json!({"version":env!("CARGO_PKG_VERSION")})),
        "decks" => {
            let c = data::open(root)?;
            rows(
                &c,
                "SELECT DISTINCT deck FROM cards WHERE id NOT IN (SELECT card FROM card_trash) UNION SELECT substr(key,12) FROM settings WHERE key LIKE 'learn:deck:%' UNION SELECT 'Imersão' ORDER BY 1 LIMIT 500",
                [],
            )
        }
        "lookup" => {
            let query = required(p, "query")?.trim();
            let found = dict::search(&dict::db(root)?, query, true)?;
            let mut output = Vec::new();
            let mut size = 0;
            for entry in found.as_array().unwrap().iter().take(60) {
                let mut item = entry.clone();
                item.as_object_mut().unwrap().retain(|k, _| {
                    matches!(
                        k.as_str(),
                        "term"
                            | "reading"
                            | "definition"
                            | "ref"
                            | "source"
                            | "level"
                            | "surface"
                            | "kind"
                    )
                });
                let n = serde_json::to_vec(&item)?.len();
                if size + n > 900_000 {
                    break;
                }
                size += n;
                output.push(item)
            }
            Ok(Value::Array(output))
        }
        "capture" => capture(root, p),
        _ => bail!("Comando indisponível para a extensão."),
    }
}

fn capture(root: &Path, p: &Value) -> Result<Value> {
    for field in [
        "term",
        "reading",
        "target",
        "sentence",
        "definition",
        "source",
        "title",
        "site",
        "deck",
    ] {
        ensure!(
            required(p, field)?.len() <= if field == "definition" { 300_000 } else { 8000 },
            "Texto longo demais."
        );
    }
    learning::validate_deck(text(p, "deck"))?;
    let site = text(p, "site");
    ensure!(
        matches!(site, "Netflix" | "Prime Video" | "YouTube" | "Navegador"),
        "Serviço inválido."
    );
    let title = format!("{} · {}", site, text(p, "title").trim());
    let work = format!("edge:{:x}", Sha256::digest(title.as_bytes()));
    let mut c = data::open(root)?;
    // Only data fields are accepted. Never forward file paths or existing IDs.
    let input = json!({
        "work":work,"term":p["term"],"reading":p["reading"],"kind":"term","sentence":p["sentence"],
        "target":p["target"],"definition":p["definition"],"source":p["source"],"ref":p["ref"],
        "offset16":p["offset16"],"pos":p["pos"].as_f64().unwrap_or(0.).clamp(0.,864000.),
        "deck":p["deck"],"labels":format!("Edge, {site}"),"image":p["image"],"recording":p["recording"]
    });
    let created = c.execute(
        "INSERT OR IGNORE INTO works(id,title,kind,changed) VALUES(?,?,'Estudo',?)",
        params![work, title, stamp()],
    )?;
    let result = data::capture(root, &mut c, &input);
    if created > 0 && result.is_err() {
        c.execute(
            "DELETE FROM works WHERE id=?1 AND NOT EXISTS(SELECT 1 FROM examples WHERE work=?1)",
            [work],
        )?;
    }
    result
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn local_only_and_scoped() -> Result<()> {
        let root = std::env::temp_dir().join(uuid::Uuid::new_v4().to_string());
        let mut frame = Vec::new();
        write_message(&mut frame, json!({"op":"decks"}))?;
        let request = read_message(frame.as_slice())?;
        assert_eq!(dispatch(&root, &request)?[0]["deck"], "Imersão");
        assert!(read_message(&[255; 4][..]).is_err());
        assert!(dispatch(&root, &json!({"op":"backup"})).is_err());
        dict::db(&root)?.execute(
            "INSERT INTO terms VALUES('海','うみ','mar','Teste','x',1,'term')",
            [],
        )?;
        let entry = dispatch(&root, &json!({"op":"lookup","query":"海に"}))?;
        assert_eq!(entry[0]["definition"], "mar");
        let mut item = json!({"op":"capture","site":"Netflix","title":"Teste","term":"海","reading":"うみ","target":"海","sentence":"🌊海に","offset16":2,"pos":41,"source":"Teste","deck":"Imersão","definition":"mar","wordFile":"ignore","imageFile":"ignore","phraseFile":"ignore"});
        item["recording"] = json!("data:audio/webm;base64,QUJD");
        assert!(dispatch(&root, &item).is_err());
        item["recording"] = Value::Null;
        let saved = dispatch(&root, &item)?;
        assert_eq!(saved["created"], true);
        assert_eq!(dispatch(&root, &item)?["duplicate"], true);
        assert_eq!(configure(&root, &json!({"op":"change"}))?, saved["example"]);
        let c = data::open(&root)?;
        let state = data::snapshot(&c, &dict::db(&root)?)?;
        assert_eq!(state["examples"][0]["pos"], 41.);
        assert_eq!(state["sources"][0]["title"], "Netflix · Teste");
        assert_eq!(state["works"], json!([]));
        Ok(())
    }
}
