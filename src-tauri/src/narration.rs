//! Local audiobook recognition. Cache only completed chunks, never the decoded audio.
use super::*;
use sha2::{Digest, Sha256};
use std::{fs, sync::Mutex};
use uuid::Uuid;

static ASR: Mutex<()> = Mutex::new(());
const PART: i64 = 300_000;

fn seconds(n: i64) -> String {
    format!("{:.3}", n as f64 / 1000.)
}

fn duration(path: &Path) -> Result<i64> {
    let probe = media::cmd("ffprobe")
        .args([
            "-v",
            "error",
            "-show_entries",
            "format=duration",
            "-of",
            "csv=p=0",
        ])
        .arg(path)
        .output()?;
    let n = String::from_utf8_lossy(&probe.stdout)
        .trim()
        .parse::<f64>()?;
    ensure!(
        probe.status.success() && n.is_finite() && n > 0.0 && n < 1e8,
        "Duração de áudio inválida"
    );
    Ok((n * 1000.).round() as i64)
}

// Prefer a pause near the next five-minute boundary, so the decoder retains complete words.
fn cut(path: &Path, start: i64, end: i64) -> i64 {
    if end - start <= PART + 12_000 {
        return end;
    }
    let target = start + PART;
    let seek = target - 8_000;
    let Ok(out) = media::cmd("ffmpeg")
        .args([
            "-nostdin",
            "-nostats",
            "-hide_banner",
            "-ss",
            &seconds(seek),
            "-i",
        ])
        .arg(path)
        .args([
            "-t",
            "16",
            "-vn",
            "-af",
            "silencedetect=noise=-36dB:d=0.32",
            "-f",
            "null",
            "-",
        ])
        .output()
    else {
        return target;
    };
    let mut left = None;
    let mut best = None;
    for line in String::from_utf8_lossy(&out.stderr).lines() {
        let value = |key: &str| {
            line.split_once(key)?
                .1
                .split_whitespace()
                .next()?
                .parse::<f64>()
                .ok()
        };
        if let Some(a) = value("silence_start:") {
            left = Some(a)
        }
        if let (Some(a), Some(b)) = (left, value("silence_end:")) {
            let mark = seek + ((a + b) * 500.).round() as i64;
            if (mark - target).abs() <= 8_000
                && best.is_none_or(|x: i64| (x - target).abs() > (mark - target).abs())
            {
                best = Some(mark)
            }
            left = None;
        }
    }
    best.unwrap_or(target)
}

fn cuda_transcription(device: accelerator::Audio, wav: &Path, stem: &Path) -> Result<Value> {
    let dir = crate::portable::directory()?.join("SubThx");
    let srt = stem.with_extension("srt");
    let mut cmd = media::cmd(
        dir.join("subthx.exe")
            .to_str()
            .context("SubThx indisponível")?,
    );
    cmd.current_dir(&dir)
        .arg("gen")
        .arg(wav)
        .args(["--vad", "firered", "-o"])
        .arg(&srt);
    device.apply(&mut cmd, &dir)?;
    ensure!(cmd.output()?.status.success(), "SubThx indisponível");
    let body = media::timed_text(&srt)?;
    ensure!(body.contains("-->"), "Sem falas");
    Ok(json!({"srt":body,"tokens":[],"engine":device.label()}))
}
fn fushi_dir(root: &Path) -> PathBuf {
    accelerator::local_component(root, "fushi-subs", "fushi-subs/fushi-subs.exe")
}
fn recognize(root: &Path, wav: &Path, stem: &Path, device: accelerator::Audio) -> Result<Value> {
    if device != accelerator::Audio::Cpu {
        if let Ok(result) = cuda_transcription(device, wav, stem) {
            return Ok(result);
        }
        let _ = fs::remove_file(stem.with_extension("srt"));
    }
    let dir = fushi_dir(root);
    let exe = dir.join("fushi-subs/fushi-subs.exe");
    let ort = dir.join("data/asr_runtime/onnxruntime-1.22.0-win-x64/onnxruntime.dll");
    let models = dir.join("data/asr_models/reazonspeech-k2-v2");
    let srt = stem.with_extension("srt");
    if exe.is_file() && ort.is_file() && models.join("tokens.txt").is_file() {
        let result = media::cmd(exe.to_str().context("Caminho do Fushi inválido")?)
            .env("ASR_DATA_DIR", dir.join("data"))
            .env("ASR_ONNXRUNTIME_LIB", ort)
            .env_remove("ASR_MODELS_MANIFEST")
            .env_remove("ASR_SERVER")
            .args([
                "transcribe",
                "--cpu",
                "--no-download",
                "--quiet",
                "-l",
                "ja",
                "-o",
            ])
            .arg(&srt)
            .arg(wav)
            .output();
        if result.is_ok_and(|o| o.status.success()) && srt.is_file() {
            let side = fs::read_to_string(stem.with_extension("tokens.jsonl")).unwrap_or_default();
            let tokens: Vec<Value> = side
                .lines()
                .map(|s| serde_json::from_str(s).unwrap_or(Value::Null))
                .collect();
            return Ok(
                json!({"srt":fs::read_to_string(srt)?,"tokens":tokens,"engine":"Fushi Subtitles"}),
            );
        }
    }
    let engine = crate::accelerator::local_component(root, "speech", "whisper-cli.exe");
    let cli = engine.join("whisper-cli.exe");
    ensure!(
        cli.is_file() && engine.join("ggml-base.bin").is_file(),
        "Reconhecimento local indisponível. Confira os modelos de voz."
    );
    let fallback = media::cmd(cli.to_str().context("Caminho do Whisper inválido")?)
        .current_dir(&engine)
        .args([
            "-ng",
            "-l",
            "ja",
            "-t",
            "4",
            "-m",
            "ggml-base.bin",
            "-osrt",
            "-of",
        ])
        .arg(stem)
        .arg("-f")
        .arg(wav)
        .output()?;
    ensure!(
        fallback.status.success(),
        "O reconhecimento de voz local falhou"
    );
    Ok(json!({"srt":fs::read_to_string(srt)?,"engine":"Whisper","tokens":[]}))
}

pub fn part(root: &Path, c: &Connection, p: &Value) -> Result<Value> {
    let work = required(p, "work")?;
    let (raw, kind, _) = data::work(c, work)?;
    let path = match kind.as_str() {
        "Novel" => study::attachment(c, work)?.context("Vincule um audiobook")?,
        "Escuta" => raw,
        _ => bail!("Escolha um livro ou uma gravação"),
    };
    let file = media::verify_file(&path, study::AUDIO)?;
    let _lock = ASR
        .lock()
        .map_err(|_| anyhow::anyhow!("Motor de fala indisponível"))?;
    let signature = library::signature(&file)?;
    let generation = fushi_dir(root)
        .join("data/asr_models/reazonspeech-k2-v2/tokens.txt")
        .is_file();
    let device = crate::portable::directory()
        .map(|base| accelerator::audio(c, &base.join("SubThx"), kind == "Novel"))
        .unwrap_or(accelerator::Audio::Cpu);
    // Only the source determines continuity. A busy GPU can change the
    // processor between chunks without invalidating the whole narration.
    let key = format!(
        "{:x}",
        Sha256::digest(format!("ja-v1/{generation}/{path}/{signature}"))
    );
    if let Some(prev) = p["key"].as_str() {
        ensure!(prev == key, "A narração mudou durante a análise.")
    }
    let start = p["start"].as_i64().unwrap_or(0);
    ensure!(start >= 0, "Início inválido");
    let cache = root.join("prepared").join("narration").join(&key);
    fs::create_dir_all(&cache)?;
    let output = cache.join(match device {
        accelerator::Audio::Cpu => format!("{start}.json"),
        accelerator::Audio::Kanaria(_) => format!("{start}-kanaria-v1.json"),
        accelerator::Audio::Kitsune(_) => format!("{start}-kitsune-005.json"),
    });
    if output.is_file() {
        if let Ok(result) = serde_json::from_slice::<Value>(&fs::read(&output)?) {
            if result["key"] == key && result["start"] == start {
                return Ok(result);
            }
        }
    }
    let total = duration(&file)?;
    ensure!(start < total, "Fim do audiobook");
    let end = cut(&file, start, total);
    let tmp = cache.join(Uuid::new_v4().to_string());
    let wav = tmp.with_extension("wav");
    let result = (|| -> Result<Value> {
        let job = media::cmd("ffmpeg")
            .args(["-nostdin", "-v", "error", "-ss", &seconds(start), "-i"])
            .arg(&file)
            .args([
                "-t",
                &seconds(end - start),
                "-map",
                "0:a:0",
                "-vn",
                "-ac",
                "1",
                "-ar",
                "16000",
                "-c:a",
                "pcm_s16le",
            ])
            .arg(&wav)
            .output()?;
        ensure!(
            job.status.success(),
            "Não foi possível decodificar a narração"
        );
        let mut value = recognize(root, &wav, &tmp, device)?;
        ensure!(
            signature == library::signature(&file)?,
            "Arquivo de áudio em alteração"
        );
        value["start"] = json!(start);
        value["end"] = json!(end);
        value["total"] = json!(total);
        value["key"] = json!(key);
        if device != accelerator::Audio::Cpu && value["engine"] != device.label() {
            return Ok(value);
        }
        let saved = tmp.with_extension("json");
        fs::write(&saved, serde_json::to_vec(&value)?)?;
        fs::rename(saved, output)?;
        Ok(value)
    })();
    for ext in ["wav", "json", "srt", "tokens.jsonl"] {
        let _ = fs::remove_file(tmp.with_extension(ext));
    }
    result
}
// A 100 Hz volume envelope is sufficient for intra-cue pauses. Keep no PCM
// and never include the path in webview messages.
pub fn evidence(root: &Path, c: &Connection, p: &Value) -> Result<Value> {
    use base64::Engine;
    use std::{io::Read, process::Stdio};
    let work = required(p, "work")?;
    let raw = study::attachment(c, work)?.context("Vincule a narração ao livro.")?;
    let file = media::verify_file(&raw, study::AUDIO)?;
    let mark = library::signature(&file)?;
    let id = format!("{:x}", Sha256::digest(format!("pauses-v1/{raw}/{mark}")));
    let dir = root.join("prepared/narration").join(id);
    fs::create_dir_all(&dir)?;
    let _guard = ASR
        .lock()
        .map_err(|_| anyhow::anyhow!("Motor de fala indisponível"))?;
    if p["voice"] == true {
        let output = dir.join("fushi.json");
        if let Ok(bytes) = fs::read(&output) {
            if let Ok(v) = serde_json::from_slice::<Value>(&bytes) {
                return Ok(v);
            }
        }
        if p["cached"] == true {
            return Ok(Value::Null);
        }
        ensure!(
            fushi_dir(root).join("fushi-subs/fushi-subs.exe").is_file(),
            "O Fushi Subtitles local não foi encontrado."
        );
        let stem = dir.join(Uuid::new_v4().to_string());
        let result = recognize(root, &file, &stem, accelerator::Audio::Cpu);
        for ext in ["srt", "tokens.jsonl"] {
            let _ = fs::remove_file(stem.with_extension(ext));
        }
        let result = result?;
        ensure!(
            result["engine"] == "Fushi Subtitles"
                && !result["tokens"].as_array().is_none_or(|t| t.is_empty()),
            "O Fushi não produziu tempos por palavra."
        );
        ensure!(
            library::signature(&file)? == mark,
            "O arquivo mudou durante a análise."
        );
        fs::write(&output, serde_json::to_vec(&result)?)?;
        return Ok(result);
    }
    let cache = dir.join("signal.bin");
    let signal = if cache.is_file() {
        fs::read(&cache)?
    } else {
        let mut proc = media::cmd("ffmpeg")
            .args(["-nostdin", "-v", "error", "-i"])
            .arg(&file)
            .args([
                "-map", "0:a:0", "-ac", "1", "-ar", "8000", "-f", "s16le", "-",
            ])
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .spawn()?;
        let mut input = std::io::BufReader::with_capacity(65536, proc.stdout.take().unwrap());
        let mut samples = vec![];
        let mut frame = [0u8; 160];
        while input.read_exact(&mut frame).is_ok() {
            let energy = frame
                .chunks_exact(2)
                .map(|s| i16::from_le_bytes([s[0], s[1]]) as f64)
                .map(|n| n * n)
                .sum::<f64>()
                / 80.;
            samples.push((10. * energy.max(1.).log10()).round() as u8);
        }
        ensure!(
            proc.wait()?.success() && !samples.is_empty(),
            "Não foi possível medir as pausas."
        );
        ensure!(library::signature(&file)? == mark, "A narração mudou.");
        let temp = dir.join(Uuid::new_v4().to_string());
        fs::write(&temp, &samples)?;
        fs::rename(temp, &cache)?;
        samples
    };
    if p["measure"] == true {
        use std::io::Write;
        let base = crate::portable::directory()?;
        let optional = components::directory(root);
        let use_cpu = optional.join("alignment/forced_aligner.onnx").is_file() && !base.join("Alinhamento/forced_aligner.onnx").is_file();
        let (net, exe) = if use_cpu {
            (optional.join("alignment"),optional.join("runtime/Scripts/python.exe"))
        } else {
            (base.join("Alinhamento"),base.join("CUDA/runtime/Scripts/python.exe"))
        };
        if !exe.is_file()
            || !net.join("vocab.json").is_file()
            || !net.join("forced_aligner.onnx").is_file()
            || !net.join("forced_aligner.onnx.data").is_file()
        {
            return Ok(Value::Null);
        }
        let rows = p["rows"].as_array().context("Texto ausente")?;
        let targets = p["inferred"]
            .as_array()
            .context("Seleção de frases ausente")?;
        ensure!(
            !targets.is_empty()
                && targets.len() <= rows.len()
                && targets
                    .iter()
                    .all(|i| i.as_u64().is_some_and(|n| n < rows.len() as u64)),
            "Índices de sincronização inválidos."
        );
        let key = format!(
            "{:x}",
            Sha256::digest(serde_json::to_vec(&json!([
                include_str!("forced_alignment.py"),
                rows,
                targets
            ]))?)
        );
        let output = dir.join(format!("tempos-{key}.json"));
        if let Ok(bytes) = fs::read(&output) {
            if let Ok(result) = serde_json::from_slice::<Value>(&bytes) {
                return Ok(result);
            }
        }
        let gpu = accelerator::available_gpu(root).filter(|_|use_cpu && accelerator::enabled(c));
        let cuda = (!use_cpu || gpu.is_some()) && accelerator::enabled(c);
        let mut cmd = media::cmd(exe.to_str().context("Caminho do motor inválido")?);
        accelerator::configure(&mut cmd, &base)?;
        if let Some(local) = gpu {cmd.env("NAGI_ALIGNMENT_CUDA",local);} else {cmd.env_remove("NAGI_ALIGNMENT_CUDA");}
        let mut child = cmd
            .args(["-I", "-u", "-c", include_str!("forced_alignment.py")])
            .arg(&net)
            .arg(&file)
            .arg(&cache)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .spawn()?;
        let body = serde_json::to_vec(&json!({"rows":rows,"inferred":targets,"cuda":cuda}))?;
        let sent = child
            .stdin
            .take()
            .context("Entrada do alinhador indisponível")?
            .write_all(&body);
        let response = child.wait_with_output()?;
        ensure!(
            response.status.success() && sent.is_ok(),
            "Não consegui medir os tempos com o modelo local. Verifique o motor de alinhamento em Motores."
        );
        ensure!(
            library::signature(&file)? == mark,
            "A narração mudou durante a medição."
        );
        let result: Value = serde_json::from_slice(&response.stdout)?;
        ensure!(
            result["measured"].is_object(),
            "Resposta inválida do alinhador."
        );
        let tmp = dir.join(Uuid::new_v4().to_string());
        fs::write(&tmp, &response.stdout)?;
        fs::rename(tmp, output)?;
        return Ok(result);
    }
    Ok(json!(
        base64::engine::general_purpose::STANDARD.encode(signal)
    ))
}
