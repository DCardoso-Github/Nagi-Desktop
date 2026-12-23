use super::*;
use std::{process::Stdio, thread::sleep, time::Duration};
#[path = "volumes.rs"]
mod volumes;

use crate::accelerator::subthx as engine;
fn ready(dir: &Path) -> bool {
    accelerator::Audio::Cpu.available(dir)
}

pub(super) fn auto_book(root: &Path, c: &Connection, data: &Value) -> bool {
    data["kind"] == "Novel"
        && data["automatic"] == true
        && data["duration"].as_f64().is_some_and(|n| n > 0.)
        && engine(root).is_ok_and(|dir| {
            ready(&dir) && accelerator::audio(c, &dir, true) != accelerator::Audio::Cpu
        })
}

pub(super) fn pending(c: &Connection, key: &str) -> Result<bool> {
    Ok(
        c.prepare("SELECT 1 FROM annotations WHERE work=? AND field='studioJob'")?
            .exists([key])?,
    )
}
fn name(p: &Value) -> Result<&str> {
    let s = required(p, "name")?.trim();
    ensure!(
        !s.is_empty()
            && s.chars().count() <= 100
            && !s.contains(['\n', '\r'])
            && (!matches!(text(p, "action"), "add" | "remove") || !s.contains(',')),
        "Use até 100 caracteres e evite vírgulas nos nomes das pastas."
    );
    Ok(s)
}
fn batch(root: &Path, c: &mut Connection, p: &Value) -> Result<Value> {
    let keys: Vec<String> = serde_json::from_value(p["ids"].clone())?;
    let op = required(p, "action")?;
    ensure!(
        !keys.is_empty()
            && keys.len() <= 10000
            && keys.iter().collect::<BTreeSet<_>>().len() == keys.len(),
        "Confira a seleção"
    );
    let tx = c.transaction_with_behavior(TransactionBehavior::Immediate)?;
    let mut count = 0;
    let mut edition = None;
    if op == "series" {
        let s = name(p)?;
        let loc = format!("nagi:series:{s}");
        let prev: Option<String> = tx
            .query_row(
                "SELECT id FROM editions WHERE location=? AND kind='Mangá'",
                [&loc],
                |r| r.get(0),
            )
            .optional()?;
        let ed = if let Some(e) = prev {
            e
        } else {
            let series = id();
            let e = id();
            tx.execute("INSERT INTO series VALUES(?,?)", params![series, s])?;
            tx.execute(
                "INSERT INTO editions VALUES(?,?,'Mangá',?,'Mangá')",
                params![e, series, loc],
            )?;
            e
        };
        edition = Some(ed);
    }
    for (i, key) in keys.iter().enumerate() {
        let (_, kind, _) = data::work(&tx, key)?;
        ensure!(kind != "Estudo", "Escolha uma obra da biblioteca");
        let n=match op {
            "add"=>tx.execute("INSERT OR IGNORE INTO shelves VALUES(?,?)",params![key,name(p)?])?,
            "remove"=>tx.execute("DELETE FROM shelves WHERE work=? AND name=?",params![key,name(p)?])?,
            "rename"=>{ensure!(keys.len()==1,"Selecione uma obra");tx.execute("UPDATE works SET title=?,changed=? WHERE id=?",params![name(p)?,stamp(),key])?},
            "series"=>{
                ensure!(kind=="Mangá","Selecione apenas mangás");
                let start=p["start"].as_i64().unwrap_or(1);
                ensure!((0..=99999).contains(&start),"Número de volume inválido");
                tx.execute("INSERT OR REPLACE INTO parts VALUES(?,?,?)",params![key,edition,start+i as i64])?
            },
            "cancel"=>tx.execute("UPDATE jobs SET revision=revision+1,state='cancelled',detail='Interrompido',priority=0 WHERE work=? AND state IN ('queued','running')",[key])?,
            "retry"|"missing"=>tx.execute("UPDATE jobs SET revision=revision+1,state='queued',detail='',done=0,total=0 WHERE work=? AND state NOT IN ('running','queued') AND (?='retry' OR state<>'done')",params![key,op])?,
            "clear"=>{
                ensure!(kind=="Mangá","Escolha um mangá");
                tx.execute("DELETE FROM pages WHERE work=?1 AND NOT EXISTS(SELECT 1 FROM page_layouts l,json_each(l.layout,'$.bubbles') b WHERE l.work=pages.work AND l.number=pages.number AND json_extract(b.value,'$.corrected')=1)",[key])?;
                refresh(&tx,key)?;
                1
            }
            "subthx"=>{
                let mode=required(p,"mode")?;
                ensure!(ready(&engine(root)?),"Baixe o pacote de IA avançado em Configurações → Componentes.");
                match mode{
                    "book"=>ensure!(kind=="Novel" && (study::attachment(&tx,key)?.is_some() || tx.prepare("SELECT 1 FROM chapter_sets WHERE book=?")?.exists([key])?),"Vincule o áudio ao livro primeiro."),
                    "gen"|"words"|"retime"=>{
                        ensure!(kind=="Escuta" || kind=="Vídeo","Use uma mídia de áudio ou vídeo");
                        if mode=="retime" {
                            ensure!(keys.len()==1,"Selecione uma obra para ajustar a legenda");
                            media::verify_file(required(p,"reference")?,&["srt","ass","vtt"])?;
                        }
                    }
                    _=>bail!("Modo indisponível")
                }
                let spec=json!({"mode":mode,"reference":text(p,"reference"),"vad":text(p,"vad")});
                tx.execute("INSERT OR REPLACE INTO annotations VALUES(?,'studioJob',?)",params![key,spec.to_string()])?;
                refresh(&tx,key)?;
                1
            }
            _=>bail!("Ação indisponível")
        };
        count += n;
    }
    tx.commit()?;
    Ok(json!(count))
}

// Give SubThx the same sentence boundaries as the reader. In particular, its
// independent EPUB parser may split furigana and chapter titles differently.
struct BookText(PathBuf);
impl Drop for BookText {
    fn drop(&mut self) {
        let _ = fs::remove_file(&self.0);
    }
}
impl BookText {
    fn write(out: &Path, plain: &str) -> Result<Self> {
        use std::io::Write;
        ensure!(
            !plain.trim().is_empty() && plain.len() <= 32_000_000,
            "Texto do livro inválido"
        );
        let path = out.join(format!("{}.txt", id()));
        let mut file = fs::File::create_new(&path)?;
        let temp = Self(path);
        let written = file.write_all(plain.as_bytes());
        drop(file);
        written?;
        Ok(temp)
    }
}

fn render(root: &Path, c: &mut Connection, p: &Value) -> Result<Value> {
    let key = required(p, "work")?;
    let revision = p["revision"].as_i64().context("Revisão inválida")?;
    let active = |db: &Connection| -> Result<bool> {
        Ok(db
            .prepare("SELECT 1 FROM jobs WHERE work=? AND revision=? AND state='running'")?
            .exists(params![key, revision])?)
    };
    ensure!(active(c)?, "Tarefa interrompida");
    let spec: Option<String> = c
        .query_row(
            "SELECT value FROM annotations WHERE work=? AND field='studioJob'",
            [key],
            |r| r.get(0),
        )
        .optional()?;
    let v: Value = if let Some(spec) = spec {
        serde_json::from_str(&spec)?
    } else {
        ensure!(
            p["autoBook"] == true && can_sync(c, key)?,
            "Nenhuma sincronização pendente"
        );
        json!({"mode":"book","vad":"firered"})
    };
    let mode = required(&v, "mode")?;
    let (source, kind, _) = data::work(c, key)?;
    let book = mode == "book";
    let audio = if book {
        ensure!(kind == "Novel", "A obra mudou");
        study::attachment(c, key)?.context("Falta a narração")?
    } else {
        source.clone()
    };
    let dir = engine(root)?;
    ensure!(ready(&dir), "SubThx indisponível");
    let out = root.join("prepared/subthx");
    fs::create_dir_all(&out)?;
    let book_text = if book {
        media::verify_file(&source, &["txt", "epub"])?;
        Some(BookText::write(&out, required(p, "bookText")?)?)
    } else {
        None
    };
    let target = out.join(format!("{}.srt", id()));
    let attempt = |device: accelerator::Audio| -> Result<String> {
        ensure!(active(c)?, "Tarefa interrompida");
        let mut cmd = media::cmd(
            dir.join("subthx.exe")
                .to_str()
                .context("Diretório inválido")?,
        );
        cmd.current_dir(&dir)
            .arg(if book || mode == "retime" {
                "sync"
            } else {
                "gen"
            })
            .arg(&audio);
        if let Some(input) = &book_text {
            cmd.arg(&input.0).arg("--respect-grouping");
        }
        if mode == "retime" {
            cmd.arg(media::verify_file(
                required(&v, "reference")?,
                &["srt", "ass", "vtt"],
            )?);
        }
        if mode == "words" {
            cmd.arg("--word-timestamps");
        }
        let vad = if text(&v, "vad") == "firered" {
            "firered"
        } else {
            "pyannote"
        };
        device.apply(&mut cmd, &dir)?;
        c.execute(
            "UPDATE jobs SET detail=? WHERE work=? AND revision=? AND state='running'",
            params![format!("SubThx · {}", device.label()), key, revision],
        )?;
        let mut child = cmd
            .args(["--vad", vad])
            .arg("-o")
            .arg(&target)
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::piped())
            .spawn()
            .context("Falha ao iniciar o SubThx")?;
        let mut pipe = child.stderr.take().unwrap();
        let logs = std::thread::spawn(move || {
            let mut tail = Vec::new();
            let mut buf = [0u8; 2048];
            while let Ok(n) = pipe.read(&mut buf) {
                if n == 0 {
                    break;
                }
                tail.extend_from_slice(&buf[..n]);
                if tail.len() > 8192 {
                    tail.drain(..4096);
                }
            }
            String::from_utf8_lossy(&tail).into_owned()
        });
        let status = loop {
            if let Some(status) = child.try_wait()? {
                break status;
            }
            if !matches!(active(c), Ok(true)) {
                let _ = child.kill();
                let _ = child.wait();
                let _ = fs::remove_file(&target);
                bail!("Tarefa interrompida")
            }
            sleep(Duration::from_millis(350));
        };
        let err = logs.join().unwrap_or_default();
        ensure!(
            status.success() && target.is_file(),
            "SubThx · {}",
            err.lines()
                .rev()
                .find(|l| !l.trim().is_empty())
                .unwrap_or("Nenhuma legenda gerada")
        );
        let raw = media::timed_text(&target)?;
        ensure!(
            raw.contains("-->") && raw.len() <= 32_000_000,
            "SubThx não encontrou falas válidas."
        );
        Ok(raw)
    };
    let mut device = accelerator::audio(c, &dir, book || mode == "retime");
    let mut fallback = false;
    let raw = match attempt(device) {
        Ok(raw) => raw,
        Err(error) => {
            let _ = fs::remove_file(&target);
            if device == accelerator::Audio::Cpu || !active(c)? {
                return Err(error);
            }
            device = accelerator::Audio::Cpu;
            fallback = true;
            attempt(device).context("CUDA indisponível e falha ao repetir na CPU")?
        }
    };
    let tx = c.transaction_with_behavior(TransactionBehavior::Immediate)?;
    ensure!(active(&tx)?, "A tarefa mudou durante o processamento");
    let output = json!({"path":target,"mode":mode,"stamp":stamp(),"engine":device.label(),"fallback":fallback});
    tx.execute(
        "INSERT OR REPLACE INTO annotations VALUES(?,'studioOutput',?)",
        params![key, output.to_string()],
    )?;
    // An explicit subtitle selection and manually edited timings take precedence.
    if !book {
        let n=tx.execute("UPDATE works SET subtitle=? WHERE id=? AND subtitle='' AND NOT EXISTS(SELECT 1 FROM annotations WHERE work=works.id AND field='sync')",params![target.to_string_lossy(),key])?;
        if n == 1 {
            tx.execute(
                "UPDATE files SET pinned=1,side=? WHERE work=?",
                params![side_signature(&target.to_string_lossy()), key],
            )?;
        }
    }
    tx.commit()?;
    Ok(json!({"content":raw,"engine":device.label(),"fallback":fallback}))
}

pub(super) fn action(root: &Path, c: &mut Connection, p: &Value) -> Result<Value> {
    match text(p, "op") {
        "volumeCover" => {
            use base64::{Engine, engine::general_purpose::STANDARD};
            let key = required(p, "work")?;
            let bytes = STANDARD.decode(required(p, "data")?)?;
            ensure!(
                bytes.len() < 2_000_000 && bytes.starts_with(&[255, 216, 255]),
                "Capa inválida"
            );
            let path = root
                .join("media")
                .join(format!("cover-{:x}.jpg", Sha256::digest(&bytes)));
            if !path.exists() {
                fs::write(&path, bytes)?
            }
            c.execute("UPDATE works SET cover=? WHERE id=? AND kind='Mangá' AND cover='' AND EXISTS(SELECT 1 FROM jobs WHERE work=? AND revision=? AND state='running')",params![path.to_string_lossy(),key,key,p["revision"].as_i64()])?;
            Ok(json!(true))
        }
        "batch" => batch(root, c, p),
        "volumePlan" => volumes::plan(root, p),
        "importVolume" => volumes::import(root, c, p),
        "volumeData" => volumes::info(c, p),
        "writeVolume" => volumes::export(c, p),
        "studioEngine" => Ok(json!(ready(&engine(root)?))),
        "studioOutput" => {
            let v: String = c.query_row(
                "SELECT value FROM annotations WHERE work=? AND field='studioOutput'",
                [required(p, "work")?],
                |r| r.get(0),
            )?;
            let mut meta: Value = serde_json::from_str(&v)?;
            meta["content"] = json!(media::timed_text(&media::verify_file(
                required(&meta, "path")?,
                &["srt"]
            )?)?);
            Ok(meta)
        }
        "renderSubs" => render(root, c, p),
        _ => bail!("Ferramenta indisponível"),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn cancel_invalidates_writes_and_rebuild_keeps_corrections() -> Result<()> {
        let root = std::env::temp_dir().join("nagi-test").join(id());
        let mut c = data::open(&root)?;
        let source = root.join("volume.png");
        fs::write(&source, b"fixture")?;
        let key = manual(
            &mut c,
            &json!({"path":source,"kind":"Mangá","title":"第1巻"}),
        )?;
        let job = next(&mut c)?;
        assert_eq!(job["work"], key);
        let page = |n: i64, corrected: bool| {
            json!({
                "op":"progress","work":key,"revision":job["revision"],"page":n,"body":"空",
                "done":n+1,"total":3,"layout":{"bubbles":[{"corrected":corrected}]}
            })
        };
        for n in 0..2 {
            assert_eq!(
                super::super::action(&root, &mut c, &page(n, n == 1), None)?,
                true
            );
        }
        assert_eq!(batch(&root, &mut c, &json!({"action":"cancel","ids":[key]}))?, 1);
        assert_eq!(
            super::super::action(&root, &mut c, &page(2, false), None)?,
            false
        );
        assert_eq!(
            c.query_row("SELECT COUNT(*) FROM pages", [], |r| r.get::<_, i64>(0))?,
            2
        );
        batch(&root, &mut c, &json!({"action":"clear","ids":[key]}))?;
        assert_eq!(
            c.query_row("SELECT group_concat(number) FROM pages", [], |r| r
                .get::<_, String>(0))?,
            "1"
        );
        assert_eq!(next(&mut c)?["work"], key);
        assert_eq!(
            super::super::action(&root, &mut c, &page(2, false), None)?,
            false
        );
        assert!(
            batch(
                &root, &mut c,
                &json!({"action":"add","ids":[key,"missing"],"name":"Teste"})
            )
            .is_err()
        );
        assert!(
            !c.prepare("SELECT 1 FROM shelves WHERE name='Teste'")?
                .exists([])?
        );
        drop(c);
        fs::remove_dir_all(root)?;
        Ok(())
    }
}
