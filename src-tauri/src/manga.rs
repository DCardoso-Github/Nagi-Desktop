use super::*;
use base64::{Engine, engine::general_purpose::STANDARD};
use rusqlite::OptionalExtension;
use std::{
    io::{BufRead, BufReader, Write},
    process::{Child, ChildStdout, Stdio},
    sync::Mutex,
};

struct Worker {
    dir: PathBuf,
    automatic: bool,
    gpu: bool,
    child: Child,
    output: BufReader<ChildStdout>,
}

impl Drop for Worker {
    fn drop(&mut self) {
        let _ = self.child.kill();
        let _ = self.child.wait();
    }
}

static WORKER: Mutex<Option<Worker>> = Mutex::new(None);

impl Worker {
    fn start(dir: PathBuf, automatic: bool, gpu_dir: Option<&Path>) -> Result<Self> {
        let local = gpu_dir.filter(|p|p.ends_with("cuda13"));
        let runtime = if let Some(gpu) = local {
            gpu.parent().context("Motor CUDA indisponível")?
        } else if gpu_dir.is_none() && dir.ends_with("ocr") {
            dir.parent().context("Diretório de componentes ausente")?
        } else {
            gpu_dir.unwrap_or(&dir)
        };
        let exe = runtime.join("runtime/Scripts/python.exe");
        let mut cmd = media::cmd(exe.to_str().context("Caminho do OCR inválido")?);
        cmd.args(["-I", "-B", "-u", "-c", include_str!("manga_ocr.py")])
            .arg(&dir)
            .env_remove("NAGI_OCR_PROFILE");
        if let Some(cuda) = gpu_dir {
            if local.is_none() {
                accelerator::configure(&mut cmd, cuda.parent().context("Pasta de motores")?)?;
            }
            cmd.arg(cuda);
        }
        let mut child = cmd
            .current_dir(&dir)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .spawn()
            .context("OCR de mangá indisponível. Confira os modelos locais.")?;
        let output = BufReader::new(child.stdout.take().unwrap());
        Ok(Self {
            dir,
            child,
            output,
            automatic,
            gpu: gpu_dir.is_some(),
        })
    }
    fn read(&mut self, pages: &[Vec<u8>], region:bool) -> Result<Value> {
        let input = self.child.stdin.as_mut().context("OCR encerrado")?;
        input.write_all(&((pages.len() as u32) | if region {0x80000000}else{0}).to_le_bytes())?;
        for data in pages {
            input.write_all(&(data.len() as u32).to_le_bytes())?;
            input.write_all(data)?;
        }
        input.flush()?;
        let mut line = String::new();
        ensure!(
            self.output.read_line(&mut line)? > 0,
            "O motor de OCR parou"
        );
        let layout: Value = serde_json::from_str(&line)?;
        ensure!(
            layout
                .as_array()
                .is_some_and(|items| items.len() == pages.len()
                    && items.iter().all(|x| x["bubbles"].is_array())),
            "Falha no OCR de mangá: {}",
            text(&layout, "error")
        );
        Ok(layout)
    }
}

pub fn test_gpu(root:&Path)->Result<()> {
    let cuda=accelerator::local_gpu(root).context("Componente CUDA incompleto.")?;
    let base = components::directory(root);
    let exe = base.join("runtime/Scripts/python.exe");
    let output=media::cmd(exe.to_str().context("Motor CUDA")?)
        .args(["-I","-B","-c",include_str!("manga_ocr.py")])
        .arg(accelerator::manga_models(root)).arg(cuda).arg("test").output()?;
    ensure!(output.status.success() && output.stdout.starts_with(b"CUDA"),
        "O teste de OCR na GPU falhou. Confira a memória livre e o driver NVIDIA. A CPU continua disponível.");
    if let Ok(mut worker)=WORKER.lock(){*worker=None;}
    Ok(())
}

pub fn detect(root: &Path, c: &Connection, p: &Value) -> Result<Value> {
    let dir = accelerator::manga_models(root);
    let mut worker = WORKER.lock().map_err(|_| anyhow::anyhow!("OCR ocupado"))?;
    if p["end"] == true {
        *worker = None;
        return Ok(Value::Null);
    }
    let batch = p["batch"].as_array();
    let pages = batch
        .map(Vec::as_slice)
        .unwrap_or_else(|| std::slice::from_ref(&p["data"]));
    ensure!((1..=4).contains(&pages.len()), "Lote inválido");
    let bytes = pages
        .iter()
        .map(|v| {
            let data = v.as_str().context("Página ausente")?;
            ensure!(data.len() <= 42_000_000, "Página grande demais");
            Ok(STANDARD.decode(data)?)
        })
        .collect::<Result<Vec<_>>>()?;
    let auto = accelerator::enabled(c);
    if worker
        .as_ref()
        .is_none_or(|w| w.dir != dir || w.automatic != auto)
    {
        *worker = None;
        let cuda = auto.then(||accelerator::manga_cuda(root)).flatten();
        *worker = Some(
            Worker::start(dir.clone(), auto, cuda.as_deref()).or_else(|e| {
                if cuda.is_some() {
                    Worker::start(dir.clone(), auto, None)
                } else {
                    Err(e)
                }
            })?,
        );
    }
    let mut result = worker.as_mut().unwrap().read(&bytes,p["region"]==true);
    if result.is_err() && worker.as_ref().is_some_and(|w| w.gpu) {
        // Replay this page once. Keep the CPU worker for the rest of this volume.
        *worker = None;
        let mut cpu = Worker::start(dir, auto, None)?;
        result = cpu.read(&bytes,p["region"]==true);
        *worker = Some(cpu);
    }
    if result.is_err() {
        *worker = None;
    }
    if batch.is_some() {
        result
    } else {
        result.map(|mut pages| pages[0].take())
    }
}

pub fn layout(c: &Connection, p: &Value) -> Result<Value> {
    let saved: Option<String> = c
        .query_row(
            "SELECT layout FROM page_layouts WHERE work=? AND number=?",
            params![required(p, "work")?, p["page"].as_i64()],
            |r| r.get(0),
        )
        .optional()?;
    Ok(match saved {
        Some(s) => serde_json::from_str(&s)?,
        None => Value::Null,
    })
}

pub fn correct(c: &mut Connection, p: &Value) -> Result<Value> {
    let tx = c.transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)?;
    let work = required(p, "work")?;
    let page = p["page"].as_i64().context("Página inválida")?;
    let idx = p["index"].as_u64().context("Balão inválido")? as usize;
    let value = required(p, "value")?.trim();
    ensure!(!value.is_empty() && value.len() < 20_000, "Confira o texto");
    let mut saved = layout(&tx, p)?;
    if saved.is_null() && p["imported"].is_object() {
        let input=&p["imported"];
        ensure!(page>=0 && input.to_string().len()<1_000_000 &&
          input["bubbles"].as_array().is_some_and(|bs| !bs.is_empty() && bs.iter().all(|b|
            b["text"].is_string() && b["box"].as_array().is_some_and(|a|a.len()==4 && a.iter().all(Value::is_number)))),
          "Confira os balões da página.");
        let digest:String=tx.query_row("SELECT f.digest FROM files f JOIN works w ON w.id=f.work WHERE f.work=? AND w.kind='Mangá'",[work],|r|r.get(0))?;
        ensure!(!digest.is_empty() && text(p,"revision")==digest,"A edição mudou. Reabra o volume.");
        saved=input.clone();
        tx.execute("INSERT OR IGNORE INTO pages(work,number,body) VALUES(?,?,'')",params![work,page])?;
        tx.execute("INSERT INTO page_layouts VALUES(?,?,?)",params![work,page,saved.to_string()])?;
    }
    let bubble = saved["bubbles"].get_mut(idx).context("O balão mudou")?;
    ensure!(
        bubble["text"] == p["original"],
        "O balão foi alterado. Reabra a página."
    );
    bubble["text"] = json!(value);
    // Offsets and confidence belong to the original recognition only.
    bubble["glyphs"] = json!([]);
    bubble["corrected"] = json!(true);
    bubble["confidence"] = Value::Null;
    let body = saved["bubbles"]
        .as_array()
        .unwrap()
        .iter()
        .map(|b| text(b, "text"))
        .collect::<Vec<_>>()
        .join("\n");
    tx.execute(
        "UPDATE page_layouts SET layout=? WHERE work=? AND number=?",
        params![saved.to_string(), work, page],
    )?;
    tx.execute(
        "UPDATE pages SET body=? WHERE work=? AND number=?",
        params![body, work, page],
    )?;
    tx.execute(
        "UPDATE jobs SET revision=revision+1,state='queued',done=0,total=0 WHERE work=?",
        [work],
    )?;
    event(
        &tx,
        "annotation",
        work,
        &json!({"field":"bubble","page":page,"index":idx}),
    )?;
    tx.commit()?;
    Ok(saved)
}
