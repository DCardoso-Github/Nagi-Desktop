//! The fixed Windows directory holds the profile pointer and WebView state.
//! Publish that pointer only after a complete, checked copy. Never delete the source profile.
use super::*;
use std::{fs, io::{self, Write}, sync::RwLock};
use tauri::Emitter;
use sha2::{Digest, Sha256};

const POINTER: &str = "nagi-profile.json";
const TREES: &[&str] = &["Biblioteca","media","prepared","componentes-022","articles","srs",
    "subtitles","manga","runtime","voice","ocr","speech","alignment","fushi-subs"];
static ACCESS: RwLock<()> = RwLock::new(());
pub struct Profile { pub config: PathBuf, pub failure: Option<String> }

pub fn resolve(config: &Path) -> Result<PathBuf> {
    let path = config.join(POINTER);
    if !path.try_exists()? { return Ok(config.to_owned()); }
    let active: PathBuf = serde_json::from_slice(&fs::read(path)?)?;
    ensure!(active.is_absolute() && active.join("study.sqlite").is_file() &&
        active.join("lexicon.sqlite").is_file(), "Reconecte a pasta {} e reabra o Nagi. Nenhuma coleção nova foi criada.", active.display());
    Ok(active)
}

pub fn shared(config: &Path) -> Result<fs::File> {
    let file = fs::File::options().read(true).write(true).create(true).truncate(false)
        .open(config.join("profile.lock"))?;
    file.try_lock_shared().context("Aguarde a transferência do perfil.")?;
    Ok(file)
}

pub fn access(app: &tauri::AppHandle) -> Result<std::sync::RwLockReadGuard<'static, ()>> {
    let guard = ACCESS.try_read().map_err(|_|anyhow::anyhow!("Organizando a biblioteca. Aguarde."))?;
    let profile = app.state::<Profile>();
    if let Some(error) = &profile.failure { bail!("{error}"); }
    let active = app.state::<PathBuf>();
    if *active != profile.config && !std::env::args_os().any(|v|v=="--demo") {
        ensure!(active.join("study.sqlite").is_file(), "A pasta de dados está desconectada. Reconecte-a.");
    }
    Ok(guard)
}

fn digest(path:&Path) -> Result<Vec<u8>> {
    let mut h = Sha256::new();
    io::copy(&mut fs::File::open(path)?, &mut h)?;
    Ok(h.finalize().to_vec())
}

fn copy_tree(src:&Path, dst:&Path) -> Result<()> {
    let meta = src.symlink_metadata()?;
    ensure!(!meta.file_type().is_symlink(), "Link não suportado em {}", src.display());
    #[cfg(windows)] {
        use std::os::windows::fs::MetadataExt;
        ensure!(meta.file_attributes() & 0x400 == 0, "Referência externa em {}",src.display());
    }
    if meta.is_dir() {
        fs::create_dir(dst)?;
        for entry in fs::read_dir(src)? {
            let entry = entry?;
            copy_tree(&entry.path(),&dst.join(entry.file_name()))?;
        }
    } else {
        ensure!(meta.is_file(), "Arquivo incompatível em {}", src.display());
        ensure!(fs::copy(src,dst)? == meta.len() && digest(src)? == digest(dst)?,
            "Não foi possível verificar {}",dst.display());
    }
    Ok(())
}

fn snapshot(src:&Path, dst:&Path) -> Result<()> {
    let db = Connection::open_with_flags(src,rusqlite::OpenFlags::SQLITE_OPEN_READ_ONLY)?;
    db.backup(rusqlite::MAIN_DB, dst, None::<fn(rusqlite::backup::Progress)>)?;
    check(&Connection::open(dst)?)
}
fn check(db:&Connection) -> Result<()> {
    ensure!(db.query_row("PRAGMA quick_check",[],|r|r.get::<_,String>(0))?=="ok",
        "Falha na verificação do banco de dados.");
    Ok(())
}

// Replace only qualified path fields. Leave definitions, sentences, notes and external paths alone.
fn relocate(db:&mut Connection, from:&Path, to:&Path) -> Result<()> {
    let tx=db.transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)?;
    let prefix = |dir: &Path| format!("{}{}",dir.display(),std::path::MAIN_SEPARATOR);
    let (a,b)=(prefix(from),prefix(to));
    for (table,cols) in [
        ("works","path subtitle cover"),("narration","path"),("cards","word_audio"),
        ("examples","image voice"),("anki_media","path"),("identifications","cover"),
        ("example_source","file"),("media_origins","source attachment"),("editions","location"),
        ("folders","path"),("observations","path"),("files","side"),("settings","value")
    ] {
        for col in cols.split_whitespace() {
            tx.execute(&format!("UPDATE {table} SET {col}=replace({col},?1,?2)
                       WHERE substr({col},1,length(?1))=?1"),params![a,b])?;
        }
    }
    let escaped = |s:&str| serde_json::to_string(s).unwrap().trim_end_matches('"').to_string();
    for (table,col) in [("chapter_sets","chapters"),("chapter_sets","inputs"),
        ("chapter_archive","items"),("annotations","value"),("settings","value"),
        ("changes","payload"),("jobs","report"),("catalog","metadata")] {
        tx.execute(&format!("UPDATE {table} SET {col}=replace({col},?1,?2)
            WHERE json_valid({col}) AND instr({col},?1)>0"),params![escaped(&a),escaped(&b)])?;
    }
    tx.commit()?;
    check(db)
}

fn transfer(config:&Path, source:&Path, parent:&Path, signal:impl Fn(&str)) -> Result<PathBuf> {
    ensure!(parent.is_absolute() && parent.is_dir(), "Escolha uma pasta existente.");
    let dest = parent.join("Nagi");
    ensure!(!dest.try_exists()?, "Já existe uma pasta Nagi aqui. Escolha outra pasta para manter os dados existentes.");
    let here = fs::canonicalize(source)?;
    let there = fs::canonicalize(parent)?;
    ensure!(!there.starts_with(&here) && !there.starts_with(fs::canonicalize(config)?),
        "Escolha uma pasta fora do perfil atual.");
    let stage = parent.join(format!(".nagi-{}",uuid::Uuid::new_v4()));
    fs::create_dir(&stage)?;
    let copy = (|| -> Result<()> {
        for name in ["study.sqlite","lexicon.sqlite"] {
            signal(name);
            snapshot(&source.join(name),&stage.join(name))?;
        }
        for &name in TREES {
            let src=source.join(name);
            if src.try_exists()? {
                signal(name);
                copy_tree(&src,&stage.join(name)).with_context(||format!("Falha ao copiar {name}"))?;
            }
        }
        signal("Atualizando caminhos");
        let mut db=Connection::open(stage.join("study.sqlite"))?;
        relocate(&mut db,source,&dest)?;
        db.execute_batch("PRAGMA wal_checkpoint(TRUNCATE)")?;
        drop(db);
        ensure!(!dest.try_exists()?, "A pasta Nagi já existe.");
        fs::rename(&stage,&dest)?;
        Ok(())
    })();
    if let Err(e) = copy {
        // This unique directory was created by this attempt and contains only our copies.
        let _ = fs::remove_dir_all(&stage);
        return Err(e);
    }
    let pointer = config.join(format!("profile-{}.tmp",uuid::Uuid::new_v4()));
    let mut file = fs::File::create_new(&pointer)?;
    file.write_all(&serde_json::to_vec(&dest)?)?;
    file.sync_all()?;
    drop(file);
    fs::rename(pointer,config.join(POINTER))?;
    Ok(dest)
}

pub fn run(app:&tauri::AppHandle,p:&Value) -> Result<Value> {
    let profile=app.state::<Profile>();
    let root=app.state::<PathBuf>();
    ensure!(!std::env::args_os().any(|arg|arg=="--demo"), "Use o perfil principal.");
    let op=required(p,"op")?;
    if op=="info" {
        return Ok(json!({"root":root.inner(),"library":root.join("Biblioteca"),"cardMedia":root.join("media").join("Cartões")}));
    }
    ensure!(matches!(op,"organize"|"move"|"cards"),"Ação inválida.");
    let _guard = ACCESS.try_write().map_err(|_|anyhow::anyhow!("Aguarde a operação em andamento e tente novamente."))?;
    let exclusive=fs::File::options().write(true).create(true).truncate(false)
        .open(profile.config.join("profile.lock"))?;
    exclusive.try_lock().context("Finalize as capturas do Edge antes de continuar.")?;
    ensure!(resolve(&profile.config)? == *root, "O perfil mudou. Reabra o Nagi.");
    ensure!(app.webview_windows().keys().all(|k| k=="main"), "Feche os leitores antes de continuar.");
    let mut db=data::open(&root)?;
    ensure!(!db.prepare("SELECT 1 FROM jobs WHERE state='running' LIMIT 1")?.exists([])?,
        "Pause a fila de processamento e aguarde o fim da tarefa atual.");
    if op=="cards" {
        let _=app.emit_to("main","storage-progress","Conferindo os anexos de cada cartão");
        let tx=db.transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)?;
        let count=card_media::finish(tx,None)?;
        let extra=if p["separate"]==true {
            let _=app.emit_to("main","storage-progress","Separando arquivos antigos do Anki sem vínculo");
            card_media::separate_unused(&root,&mut db)?
        } else {0};
        return Ok(json!({"count":count,"extra":extra}));
    }
    if op=="organize" {
        let count=library::managed::organize(&mut db)?;
        return Ok(json!({"count":count}));
    }
    drop(db);
    let dest=transfer(&profile.config,&root,Path::new(required(p,"folder")?), |step| {
        let _=app.emit_to("main","storage-progress",step);
    })?;
    app.request_restart();
    Ok(json!({"root":dest}))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn checked_copy_rebases_only_the_new_profile_and_refuses_nested_targets() -> Result<()> {
        let base=std::env::temp_dir().join("nagi-test").join(uuid::Uuid::new_v4().to_string());
        let src=base.join("origem");
        let target=base.join("日本語 e estudos");
        fs::create_dir_all(&target)?;
        let db=data::open(&src)?;
        drop(dict::db(&src)?);
        let sound=src.join("media").join("例.mp3");
        fs::write(&sound,b"clip")?;
        db.execute("INSERT INTO settings VALUES('pronunciation',?)",[sound.to_string_lossy()])?;
        db.execute("INSERT INTO works(id,title,kind,path,changed) VALUES('abc','海','Novel',?,0)",
            [sound.to_string_lossy()])?;
        db.execute("INSERT INTO chapter_sets(book,inputs,manual,planned,chapters)
            VALUES('abc','[]',0,'x',?)",[json!([{"local":sound,"path":"external"}]).to_string()])?;
        assert!(transfer(&src,&src,&src.join("media"), |_|{}).is_err());
        assert_eq!(resolve(&src)?,src);
        let dest=transfer(&src,&src,&target, |_|{})?;
        assert_eq!(resolve(&src)?,dest);
        assert!(transfer(&src,&src,&target, |_|{}).is_err());
        assert!(sound.is_file());
        let new_sound=dest.join("media").join("例.mp3");
        assert_eq!(fs::read(&new_sound)?,b"clip");
        let copied=data::open(&dest)?;
        assert_eq!(Path::new(&data::work(&copied,"abc")?.0),new_sound);
        assert_eq!(Path::new(&data::work(&db,"abc")?.0),sound);
        let info:String=copied.query_row("SELECT chapters FROM chapter_sets",[], |r|r.get(0))?;
        assert_eq!(serde_json::from_str::<Value>(&info)?[0]["local"],json!(new_sound));
        assert_eq!(copied.query_row("SELECT value FROM settings WHERE key='pronunciation'",[], |r|r.get::<_,String>(0))?,new_sound.to_string_lossy());
        Ok(())
    }
}
