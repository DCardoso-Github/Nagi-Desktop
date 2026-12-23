//! Install verified resources without distributing study data with the executable.
use super::*;
use sha2::{Digest, Sha256};
use std::{
    fs,
    io,
    sync::Mutex,
    time::Duration,
};
use uuid::Uuid;

const INDEX_SHA: &str = "683a31df7c258a27a1dba132bfd10e61e98bbd7690daaf79825ade706d8aeedd";
const MODULES: &str = include_str!("components.json");
static INSTALL: Mutex<()> = Mutex::new(());
pub static DICTIONARIES: Mutex<()> = Mutex::new(());
pub fn directory(root: &Path) -> PathBuf {
    root.join("componentes-022")
}

struct Scratch(PathBuf);
impl Scratch {
    fn new(root: &Path) -> Result<Self> {
        let path = root.join(format!("temp-{}", Uuid::new_v4()));
        fs::create_dir_all(&path)?;
        Ok(Self(path))
    }
}
impl Drop for Scratch {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}
fn hash(file: &mut fs::File) -> Result<String> {
    use std::io::Seek;
    let mut digest = Sha256::new();
    io::copy(file, &mut digest)?;
    file.rewind()?;
    Ok(format!("{:x}", digest.finalize()))
}
fn checked(path: &Path, sha: &str) -> Result<fs::File> {
    let label = path.file_name().unwrap_or_default().to_string_lossy();
    let mut input = fs::File::open(path)
        .with_context(|| format!("Arquivo ausente ou inacessível · {label}"))?;
    ensure!(
        hash(&mut input)? == sha,
        "A verificação de {label} falhou. Baixe o arquivo novamente."
    );
    Ok(input)
}
fn installed(root: &Path, key: &str) -> bool {
    let dir = directory(root).join(key);
    match key {
        "runtime" => dir.join("Scripts/python.exe").is_file(),
        "cuda13" => dir.join("onnxruntime/capi/onnxruntime_providers_cuda.dll").is_file()
            && dir.join("nvidia/cudnn/bin/cudnn64_9.dll").is_file() && installed(root,"runtime"),
        "voicevox" => dir.join("0.vvm").is_file() && installed(root,"runtime"),
        "ocr" => dir.join("model.onnx").is_file() && installed(root, "runtime"),
        "speech" => dir.join("whisper-cli.exe").is_file(),
        "fushi-subs" => dir.join("fushi-subs/fushi-subs.exe").is_file(),
        "alignment" => dir.join("forced_aligner.onnx.data").is_file() && installed(root, "runtime"),
        "voice" => dir.join("android.db").is_file(),
        _ => false,
    }
}
// All work for a single install runs on one blocking worker. Scope the emitter
// to that call so unrelated tasks and offline tests do not send progress events.
thread_local! {
    static REPORT: std::cell::RefCell<Option<tauri::AppHandle>> = const { std::cell::RefCell::new(None) };
}
pub fn reporting(root:&Path,p:&Value,app:Option<&tauri::AppHandle>)->Result<Value>{
    struct Reset;
    impl Drop for Reset { fn drop(&mut self){REPORT.set(None);} }
    let _reset=Reset;
    REPORT.set(app.cloned());
    run(root,p)
}
fn progress(data:Value) {
    use tauri::Emitter;
    REPORT.with_borrow(|handle|if let Some(app)=handle {
        let _=app.emit_to("main","nagi-component-progress",data);
    });
}
fn download_size(raw:&str)->Option<u64>{
    // Redirects have their own Content-Length. Resumed transfers use Content-Range.
    let last=raw.rsplit("HTTP/").next()?;
    let mut total=None;
    for line in last.lines().skip(1) {
        if line.is_empty() {break;}
        let Some((name,val))=line.split_once(':') else {continue};
        if name.eq_ignore_ascii_case("content-range"){
            return val.rsplit_once('/')?.1.trim().parse().ok();
        }
        if name.eq_ignore_ascii_case("content-length"){total=val.trim().parse().ok();}
    }
    total
}
#[test]
fn progress_uses_final_response_and_full_size(){
    assert_eq!(download_size("HTTP/1.1 302\r\ncontent-length: 40\r\n\r\nHTTP/2 200\r\nContent-Length: 90\r\n"),Some(90));
    assert_eq!(download_size("HTTP/2 206\nContent-Length: 60\nContent-Range: bytes 30-89/90\n"),Some(90));
    assert_eq!(download_size("HTTP/2 200\nTransfer-Encoding: chunked\n"),None);
}
fn fetch(url: &str, to: &Path) -> Result<()> {
    let curl = PathBuf::from(std::env::var_os("SystemRoot").context("Windows indisponível")?)
        .join("System32/curl.exe");
    let executable = curl.to_str().context("Caminho do Windows inválido")?;
    for attempt in 0..4 {
        let resume = to.metadata().is_ok_and(|m| m.len() > 0);
        let mut command = media::cmd(executable);
        command.args(["-q", "--fail", "--silent", "--location",
            "--proto", "=https", "--proto-redir", "=https", "--connect-timeout", "20",
            "--speed-time", "90", "--speed-limit", "1024", "--max-time", "1800"]);
        if resume { command.args(["--continue-at", "-"]); }
        let temp=Scratch::new(to.parent().context("Destino do componente")?)?;
        let headers=temp.0.join("response");
        let mut child = command.arg("--dump-header").arg(&headers).arg("--output").arg(to).arg(url).spawn()
            .context("Abra o Windows Update para atualizar o curl do Windows.")?;
        let phase=if attempt>0 {"Retomando download"} else {"Baixando"};
        let mut next=std::time::Instant::now();
        let status=loop {
            if let Some(status)=child.try_wait()? { break status; }
            if std::time::Instant::now()>=next {
                let done=fs::File::open(to).and_then(|f| f.metadata()).map(|m|m.len()).unwrap_or(0);
                let total=fs::read(&headers).ok().and_then(|b|download_size(&String::from_utf8_lossy(&b)));
                progress(json!({"phase":phase,"done":done,"total":total}));
                next=std::time::Instant::now()+std::time::Duration::from_millis(400);
            }
            std::thread::sleep(std::time::Duration::from_millis(65));
        };
        if status.success() { return Ok(()); }
        // A server may not support byte ranges, or a stale partial may already be too large.
        if resume && matches!(status.code(), Some(33 | 36 | 22)) {
            fs::remove_file(to)?;
        }
        if attempt < 3 { std::thread::sleep(std::time::Duration::from_secs(1 << attempt)); }
    }
    bail!("Falha no download. Confira a conexão e o espaço livre e tente novamente.")
}
fn download(root: &Path, key: &str, source: &impl Fn(&str, &Path) -> Result<()>) -> Result<()> {
    let modules: Value = serde_json::from_str(MODULES)?;
    let files = modules[key].as_array().context("Componente desconhecido")?;
    if matches!(key, "ocr" | "alignment" | "voicevox" | "cuda13") {
        download(root, "runtime", source)?;
    }
    if installed(root, key) {
        return Ok(());
    }
    let base = directory(root);
    let temp = Scratch::new(&base)?;
    let output = temp.0.join("files");
    fs::create_dir(&output)?;
    for (i,asset) in files.iter().enumerate() {
        let name = required(asset, "file")?;
        progress(json!({"phase":"Preparando download","file":name,"index":i+1,"count":files.len(),"done":0,"total":null}));
        let file = temp.0.join(name);
        source(required(asset, "url")?, &file)?;
        progress(json!({"phase":"Verificando integridade","done":0,"total":null}));
        let data = checked(&file, required(asset, "sha")?)?;
        progress(json!({"phase":"Instalando arquivos"}));
        if name.ends_with(".zip") || name.ends_with(".whl") {
            // Only archives named and pinned by the compiled manifest can contain programs.
            let mut z = zip::ZipArchive::new(data)?;
            z.extract(&output)?;
        } else if name.ends_with(".tgz") || name.ends_with(".tar.gz") {
            let tar = PathBuf::from(std::env::var_os("SystemRoot").context("Windows indisponível")?).join("System32/tar.exe");
            ensure!(media::cmd(tar.to_str().context("Windows")?)
                .arg("-xf").arg(&file).arg("-C").arg(&output).status()?.success(),
                "Não foi possível preparar os arquivos de voz.");
        } else {
            drop(data);
            fs::rename(&file, output.join(name))?;
        }
    }
    fs::rename(&output, base.join(key))
        .context("Não foi possível concluir a instalação do componente.")?;
    ensure!(
        installed(root, key),
        "O pacote não contém o motor esperado."
    );
    Ok(())
}
const SUBTHX_ZIP: &str = "https://github.com/Kellenok/SubThx/releases/download/v0.2.6/subthx-0.2.6-windows-x64.zip";
const SUBTHX_SHA: &str = "bfe1033cd03296c5be1959c358de56b107d9754ea5ebc5e43776fb9678006446";
const SUBTHX_FILES: &str = include_str!("../engine-manifests/SubThx.json");

fn model_url(file: &str) -> Result<String> {
    let (repo, rev) = match file.split('/').next().unwrap_or("") {
        "kitsune-p0.05b" | "nemo80_fbanks.npy" => ("kitsune","62a5559038be824139716492cadabb196752ad32"),
        "kanaria-v1.0" => ("kanaria","ad6fb0f8bfb15848c628783d6e0c219361df16e1"),
        "ja-punct" => ("ja-punct","f1c178d4d70db4ee98b95dec618ed05d2439e8ea"),
        "pyannote-vad" => ("pyannote-vad","82bfe3436d351cf1fa021b622c36d4a99edafd0f"),
        name if name.starts_with("firered_") => ("firered-vad","8d9b1ee9c8f785936de7545b03cd31771267928d"),
        _ => bail!("Modelo de fala desconhecido.")
    };
    Ok(format!("https://huggingface.co/subthx/{repo}-onnx/resolve/{rev}/{file}"))
}

fn subthx_ready(dir: &Path) -> bool {
    use accelerator::Audio::*;
    Cpu.available(dir) && Kitsune(1).available(dir) && Kanaria(1).available(dir)
}

// Only the files in the compiled manifest can reach a live engine. Keep verified
// models across network failures, separately from the installed directory.
fn install_subthx(root: &Path, source: &impl Fn(&str, &Path) -> Result<()>) -> Result<()> {
    let base = directory(root);
    let dest = base.join("SubThx");
    if subthx_ready(&dest) { return Ok(()); }
    let stage = base.join(".subthx-0.2.6.partial");
    fs::create_dir_all(&stage)?;
    let tmp = Scratch::new(&base)?;
    let archive = tmp.0.join("subthx.zip");
    let mut zip = None;
    let files: std::collections::BTreeMap<String,String> = serde_json::from_str(SUBTHX_FILES)?;
    let count=files.len();
    for (i,(name,sha)) in files.into_iter().enumerate() {
        progress(json!({"phase":"Preparando modelo","file":name,"index":i+1,"count":count,"done":0,"total":null}));
        let target = stage.join(&name);
        if checked(&target, &sha).is_ok() { continue; }
        let file = if name.starts_with("models/") {
            base.join(format!(".subthx-{sha}.part"))
        } else { tmp.0.join("download") };
        if let Some(model) = name.strip_prefix("models/") {
            if checked(&file, &sha).is_err() {
                source(&model_url(model)?, &file).with_context(||format!("Falha ao baixar {model}. Tente novamente para continuar."))?;
            }
        } else {
            if zip.is_none() {
                source(SUBTHX_ZIP, &archive)?;
                zip = Some(zip::ZipArchive::new(checked(&archive, SUBTHX_SHA)?)?);
            }
            let mut asset = zip.as_mut().context("SubThx")?.by_name(&name)?;
            io::copy(&mut asset, &mut fs::File::create(&file)?)?;
        }
        progress(json!({"phase":"Verificando modelo","done":0,"total":null}));
        if let Err(error) = checked(&file, &sha) {
            let _ = fs::remove_file(&file);
            return Err(error).with_context(||format!("Arquivo inválido no pacote de IA · {name}"));
        }
        fs::create_dir_all(target.parent().context("Destino do modelo")?)?;
        fs::rename(&file, target)?;
    }
    ensure!(subthx_ready(&stage), "Modelos do SubThx incompletos.");
    let backup = tmp.0.join("old");
    if dest.exists() { fs::rename(&dest, &backup)?; }
    if let Err(err) = fs::rename(&stage, &dest) {
        if backup.exists() { fs::rename(&backup, &dest)?; }
        return Err(err.into());
    }
    Ok(())
}

fn advanced_ready(root: &Path) -> bool {
    (installed(root, "ocr") && installed(root, "alignment") && installed(root, "cuda13")
        && subthx_ready(&directory(root).join("SubThx"))) || crate::portable::installed().unwrap_or(false)
}

fn data_index(path: &Path) -> Result<Value> {
    let input = checked(&path.join("Nagi-Dados.json"), INDEX_SHA)?;
    let index: Value = serde_json::from_reader(input)?;
    ensure!(
        index["format"] == "nagi-dados/1",
        "Versão do acervo incompatível."
    );
    Ok(index)
}
fn extract_parts(index: &Value, folder: &Path, key: &str, stage: &Path) -> Result<()> {
    let mut count = 0;
    for a in index["assets"]
        .as_array()
        .context("Índice de arquivos ausente")?
    {
        let name = required(a, "name")?;
        let prefix = if key == "voice" {
            "Pronuncia"
        } else {
            "Dicionarios"
        };
        if !name.starts_with(prefix) {
            continue;
        }
        count += 1;
        progress(json!({"phase":"Verificando e extraindo","file":name,"index":count,"count":if key=="voice" {8} else {18}}));
        ensure!(
            name == format!("{prefix}-{count:03}.zip"),
            "Partes fora de ordem."
        );
        let file = checked(&folder.join(name), required(a, "sha256")?)?;
        let mut z = zip::ZipArchive::new(file)?;
        for i in 0..z.len() {
            let mut entry = z.by_index(i)?;
            let n = entry.name();
            let article = n
                .strip_prefix("articles/")
                .and_then(|s| s.strip_suffix(".sqlite"))
                .is_some_and(|h| h.len() == 64 && h.bytes().all(|b| b.is_ascii_hexdigit()));
            ensure!(
                if key == "voice" {
                    n == "android.db"
                } else {
                    n == "lexicon.sqlite" || article
                },
                "Arquivo inesperado no acervo."
            );
            let path = stage.join(n);
            if article {
                fs::create_dir_all(stage.join("articles"))?;
            }
            let mut out = fs::OpenOptions::new()
                .create(true)
                .append(true)
                .open(path)?;
            io::copy(&mut entry, &mut out)?;
        }
    }
    ensure!(count > 0, "Conjunto incompleto.");
    Ok(())
}
fn empty(c: &Connection) -> Result<bool> {
    Ok(!c.prepare("SELECT 1 FROM packages UNION ALL SELECT 1 FROM terms UNION ALL SELECT 1 FROM meta LIMIT 1")?.exists([])?)
}
fn restore_dict(root: &Path, stage: &Path) -> Result<()> {
    let _guard = DICTIONARIES
        .lock()
        .map_err(|_| anyhow::anyhow!("Dicionários ocupados"))?;
    let mut current = dict::db(root)?;
    ensure!(
        empty(&current)?,
        "Este perfil já tem dicionários. A coleção existente foi preservada."
    );
    let source = Connection::open_with_flags(
        stage.join("lexicon.sqlite"),
        rusqlite::OpenFlags::SQLITE_OPEN_READ_ONLY,
    )?;
    source.execute_batch("PRAGMA trusted_schema=OFF")?;
    ensure!(!empty(&source)?, "O acervo está vazio.");
    fs::create_dir_all(root.join("articles"))?;
    for e in fs::read_dir(stage.join("articles"))? {
        let e = e?;
        let target = root.join("articles").join(e.file_name());
        if target.exists() {
            ensure!(
                hash(&mut fs::File::open(&target)?)? == hash(&mut fs::File::open(e.path())?)?,
                "Um artigo existente é diferente. A coleção foi preservada."
            );
        } else {
            fs::rename(e.path(), target)?;
        }
    }
    // Keep SQLite in charge of committing the complete snapshot, including in WAL mode.
    let backup = rusqlite::backup::Backup::new(&source, &mut current)?;
    backup.run_to_completion(4096, Duration::from_millis(2), None)?;
    Ok(())
}
fn restore(root: &Path, key: &str, folder: &Path) -> Result<()> {
    ensure!(
        matches!(key, "dictionary" | "voice"),
        "Recurso desconhecido"
    );
    let base = directory(root);
    if key == "dictionary" {
        ensure!(
            empty(&dict::db(root)?)?,
            "Este perfil já possui dicionários. A coleção foi preservada."
        );
    }
    if !installed(root, key) {
        let index = data_index(folder)?;
        let tmp = Scratch::new(&base)?;
        let stage = tmp.0.join("data");
        fs::create_dir(&stage)?;
        extract_parts(&index, folder, key, &stage)?;
        if key == "dictionary" {
            return restore_dict(root, &stage);
        }
        fs::rename(&stage, base.join(key))?;
    }
    if key == "voice" {
        pronunciation::setup(
            &data::open(root)?,
            &base.join(key).join("android.db").to_string_lossy(),
        )?;
    }
    Ok(())
}
fn deck_info(key: &str) -> Result<(&'static str, &'static str)> {
    match key {
        "vocabulary" => Ok((
            "Vocabulario.apkg",
            "16468b63a7b1ce78be02c43fbed2260f3ad7e0477b4a6f815c557aca15b097c6",
        )),
        "grammar" => Ok((
            "Gramatica.apkg",
            "33ac34a394d4bae25651eb6c5df25338d2217e3e2b3593eda715880560d0ccdd",
        )),
        _ => bail!("Baralho desconhecido"),
    }
}
fn private_page(key: &str) -> Result<Value> {
    let link = if key == "resources" {
        "https://github.com/DCardoso-Github/Nagi-Dados/releases/tag/v0.22.0".to_owned()
    } else {
        format!(
            "https://github.com/DCardoso-Github/Nagi-Dados/releases/download/v0.22.0/{}",
            deck_info(key)?.0
        )
    };
    let explorer = PathBuf::from(std::env::var_os("SystemRoot").context("Windows indisponível")?)
        .join("explorer.exe");
    media::cmd(explorer.to_str().context("Caminho do Windows inválido")?)
        .arg(link)
        .spawn()?;
    Ok(Value::Null)
}
pub fn speak(root: &Path, p: &Value) -> Result<Value> {
    use std::io::Write;
    use std::process::Stdio;
    let sentence = required(p, "sentence")?.trim();
    ensure!(!sentence.is_empty() && sentence.chars().count() <= 400 && !sentence.contains('\0'),
        "Escolha uma frase de até 400 caracteres.");
    let speaker = match p["speaker"].as_i64() { Some(3) => "3", _ => "2" };
    ensure!(installed(root,"voicevox"), "Instale as vozes japonesas em Ajustes → Pronúncia.");
    let folder = root.join("media").join("Vozes").join("VOICEVOX");
    fs::create_dir_all(&folder)?;
    let id = format!("{:x}", Sha256::digest(format!("0.17.1/{speaker}/{sentence}").as_bytes()));
    let target = folder.join(format!("{id}.wav"));
    if !target.is_file() {
        let base = directory(root);
        let python = base.join("runtime/Scripts/python.exe");
        let mut child = media::cmd(python.to_str().context("Motor de fala")?)
            .args(["-I", "-B", "-c", include_str!("voicevox.py")])
            .arg(base.join("voicevox")).arg(speaker)
            .stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::piped()).spawn()?;
        child.stdin.take().context("Entrada da voz")?.write_all(sentence.as_bytes())?;
        let data = child.wait_with_output()?;
        ensure!(data.status.success() && data.stdout.len() > 44 && data.stdout.starts_with(b"RIFF")
            && &data.stdout[8..12] == b"WAVE", "O VOICEVOX não conseguiu ler esta frase.");
        let tmp = Scratch::new(&folder)?;
        let file = tmp.0.join("voice.wav");
        fs::write(&file, &data.stdout)?;
        if let Err(e) = fs::rename(file,&target) {
            if !target.is_file() { return Err(e.into()); }
        }
    }
    Ok(json!(target))
}

pub fn run(root: &Path, p: &Value) -> Result<Value> {
    let op = required(p, "op")?;
    if op == "page" {
        return private_page(required(p, "key")?);
    }
    if op != "status" {
        let _lock = INSTALL
            .try_lock()
            .map_err(|_| anyhow::anyhow!("Há outra instalação em andamento."))?;
        let key = required(p, "key")?;
        match op {
            "deck" => {
                let (_, sha) = deck_info(key)?;
                let path = media::verify_file(required(p, "path")?, &["apkg"])?;
                let mut src = checked(&path, sha)?;
                let scratch = Scratch::new(&directory(root))?;
                let copy = scratch.0.join(if key == "grammar" { "Nihongo Kyoushi.apkg" } else { "Ankidrone Essentials V9.apkg" });
                io::copy(&mut src, &mut fs::File::create(&copy)?)?;
                return anki::import_deck(root, &copy);
            }
            "download" if key == "advanced" => {
                if !advanced_ready(root) {
                    for item in ["ocr", "alignment", "cuda13"] {
                        download(root, item, &fetch)?;
                    }
                    install_subthx(root, &fetch)?;
                    ensure!(advanced_ready(root), "Pacote de IA incompleto. Tente novamente.");
                }
            }
            "download" if key=="cuda13" => {
                download(root,"ocr",&fetch)?;
                download(root,key,&fetch)?;
                manga::test_gpu(root)?;
            }
            "download" => download(root, key, &fetch)?,
            "restore" => restore(root, key, Path::new(required(p, "folder")?))?,
            _ => bail!("Ação desconhecida."),
        }
    }
    let mut state = json!({"dictionary": !empty(&dict::db(root)?)?});
    for key in [
        "voice",
        "voicevox",
        "cuda13",
        "runtime",
        "ocr",
        "alignment",
        "speech",
        "fushi-subs",
    ] {
        state[key] = json!(installed(root, key));
    }
    state["advanced"] = json!(advanced_ready(root));
    Ok(state)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn advanced_verifies_every_file_before_installing() -> Result<()> {
        let tmp = Scratch::new(&std::env::temp_dir())?;
        let files: std::collections::BTreeMap<String,String> = serde_json::from_str(SUBTHX_FILES)?;
        for name in files.keys().filter_map(|n| n.strip_prefix("models/")) {
            assert!(model_url(name)?.ends_with(name));
        }
        assert!(install_subthx(&tmp.0, &|url, path| {
            assert_eq!(url, SUBTHX_ZIP);
            fs::write(path, b"bad")?;
            Ok(())
        }).is_err());
        assert!(!directory(&tmp.0).join("SubThx").exists());
        Ok(())
    }
    #[test]
    #[ignore = "Downloads SubThx and all its models to an isolated folder"]
    fn subthx_download() -> Result<()> {
        let tmp = Scratch::new(&std::env::temp_dir())?;
        install_subthx(&tmp.0, &fetch)?;
        assert!(subthx_ready(&directory(&tmp.0).join("SubThx")));
        install_subthx(&tmp.0, &|_,_| panic!("Repeated download"))?;
        Ok(())
    }
    #[test]
    fn rejects_untrusted_inputs_and_preserves_profiles() -> Result<()> {
        let dir = Scratch::new(&std::env::temp_dir())?;
        let root = &dir.0;
        let file = root.join("Nagi-Dados.json");
        fs::write(file, b"{}")?;
        assert!(data_index(root).is_err());
        assert!(deck_info("..").is_err());
        assert!(download(root, "../ocr", &|_, _| panic!()).is_err());
        assert!(
            download(root, "speech", &|_, to| {
                fs::write(to, b"bad")?;
                Ok(())
            })
            .is_err()
        );
        assert!(!installed(root, "speech"));
        dict::db(root)?.execute("INSERT INTO packages(title)VALUES('meu')", [])?;
        assert!(restore(root, "dictionary", root).is_err());
        assert_eq!(
            dict::db(root)?
                .query_row("SELECT title FROM packages", [], |r| r.get::<_, String>(0))?,
            "meu"
        );
        Ok(())
    }
    #[test]
    #[ignore = "Needs a private copy of release resources and 14 GB free"]
    fn release_roundtrip() -> Result<()> {
        let folder = PathBuf::from(std::env::var_os("NAGI_PACKS").context("NAGI_PACKS")?);
        let tmp = Scratch::new(&std::env::temp_dir())?;
        let root = &tmp.0;
        let cards = || -> Result<i64> {
            Ok(data::open(root)?.query_row("SELECT count(*) FROM cards", [], |r| r.get(0))?)
        };
        assert_eq!(cards()?, 0);
        restore(root, "dictionary", &folder)?;
        assert_eq!(
            dict::db(root)?
                .query_row("SELECT count(*) FROM packages", [], |r| r.get::<_, i64>(0))?,
            50
        );
        ensure!(
            dict::db(root)?
                .prepare("SELECT 1 FROM terms WHERE term='成績'")?
                .exists([])?
        );
        println!("dictionary OK");
        restore(root, "voice", &folder)?;
        let db = Connection::open(directory(root).join("voice/android.db"))?;
        ensure!(db.prepare("SELECT 1 FROM entries e JOIN android a ON a.source=e.source AND a.file=e.file WHERE expression='彼女' AND length(a.data)>80")?.exists([])?);
        assert_eq!(cards()?, 0);
        println!("voice OK, no automatic cards");
        for (key, count) in [("grammar", 434), ("vocabulary", 7551)] {
            let file = folder.join(deck_info(key)?.0);
            let result = run(root, &json!({"op":"deck","key":key,"path":file}))?;
            assert_eq!(result["created"], count);
            assert_eq!(result["missing"], 0);
            println!("{key} OK {count}");
        }
        Ok(())
    }
    #[test]
    #[ignore = "Local mirror of the downloadable processing components"]
    fn optional_modules() -> Result<()> {
        let folder = PathBuf::from(std::env::var_os("NAGI_MODULES").context("NAGI_MODULES")?);
        let tmp = Scratch::new(&std::env::temp_dir())?;
        for key in ["speech", "fushi-subs", "ocr", "alignment"] {
            download(&tmp.0, key, &|url, path| {
                let dest = if url.contains("ForcedAligner") {
                    folder.join("Alinhamento")
                } else if url.contains("huggingface") {
                    folder.join("Manga")
                } else {
                    folder.join("downloads")
                };
                fs::copy(dest.join(path.file_name().unwrap()), path)?;
                Ok(())
            })?;
            assert!(installed(&tmp.0, key));
            println!("{key} OK");
        }
        let exe = directory(&tmp.0).join("runtime/Scripts/python.exe");
        let status = media::cmd(exe.to_str().unwrap())
            .args(["-I", "-B", "-c", "import onnxruntime, numpy, PIL"])
            .status()?;
        assert!(status.success());
        Ok(())
    }
}
