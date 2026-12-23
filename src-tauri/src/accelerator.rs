//! Local device discovery and inference settings. Only child processes receive DLL paths.
use super::*;
use rusqlite::OptionalExtension;
use std::{env, fs, process::Command};

pub fn engines() -> Result<PathBuf> {
    #[cfg(debug_assertions)]
    let base = Path::new(env!("CARGO_MANIFEST_DIR"))
        .parent()
        .unwrap()
        .to_owned();
    #[cfg(not(debug_assertions))]
    let base = env::current_exe()?
        .parent()
        .context("Pasta do Nagi")?
        .to_owned();
    Ok(base.join("Motores"))
}
pub fn local_component(root: &Path, name: &str, exe: &str) -> PathBuf {
    let local = components::directory(root).join(name);
    if local.join(exe).is_file() {return local;}
    if let Ok(engines) = engines() {
        let dir = engines.join(name);
        if dir.join(exe).is_file() {
            return dir;
        }
    }
    root.join(name)
}
pub fn manga_models(root: &Path) -> PathBuf {
    let local = components::directory(root).join("ocr");
    if has(&local,&["detector.onnx","model.onnx","vocab.json"]) {return local;}
    if let Ok(engines) = engines() {
        let dir = engines.join("Manga");
        if has(
            &dir,
            &[
                "detector.onnx",
                "model.onnx",
                "vocab.json",
                "runtime/Scripts/python.exe",
            ],
        ) {
            return dir;
        }
    }
    root.join("manga")
}
pub fn subthx(root: &Path) -> Result<PathBuf> {
    let local = components::directory(root).join("SubThx");
    if Audio::Cpu.available(&local) { return Ok(local); }
    Ok(crate::portable::directory()?.join("SubThx"))
}
fn libraries(base: &Path) -> [PathBuf; 2] {
    let nvidia = if base.ends_with("componentes-022") {
        base.join("cuda13/nvidia")
    } else {
        base.join("CUDA/runtime/Lib/site-packages/nvidia")
    };
    [nvidia.join("cu13/bin/x86_64"), nvidia.join("cudnn/bin")]
}
pub fn child_path(dirs: impl IntoIterator<Item = PathBuf>) -> Result<std::ffi::OsString> {
    let old = env::var_os("PATH").unwrap_or_default();
    let paths = dirs
        .into_iter()
        .chain([engines()?.join("Core")])
        .chain(env::split_paths(&old));
    Ok(env::join_paths(paths)?)
}
pub fn configure(cmd: &mut Command, base: &Path) -> Result<()> {
    cmd.env("PATH", child_path(libraries(base))?);
    Ok(())
}
fn has(dir: &Path, files: &[&str]) -> bool {
    files
        .iter()
        .all(|s| fs::metadata(dir.join(s)).is_ok_and(|m| m.is_file() && m.len() > 0))
}
fn runtime(base: &Path) -> bool {
    let [cuda, dnn] = libraries(base);
    has(
        &cuda,
        &[
            "cublas64_13.dll",
            "cublasLt64_13.dll",
            "cudart64_13.dll",
            "cufft64_12.dll",
            "nvrtc64_130_0.dll",
        ],
    ) && has(
        &dnn,
        &[
            "cudnn64_9.dll",
            "cudnn_graph64_9.dll",
            "cudnn_ops64_9.dll",
            "cudnn_cnn64_9.dll",
            "cudnn_engines_precompiled64_9.dll",
        ],
    )
}

#[derive(Default)]
struct Gpu {
    name: String,
    total: u32,
    free: u32,
}
fn query() -> Option<Gpu> {
    let exe = PathBuf::from(env::var_os("SystemRoot")?).join("System32/nvidia-smi.exe");
    let output = media::cmd(exe.to_str()?)
        .args([
            "-i",
            "0",
            "--query-gpu=name,memory.total,memory.free",
            "--format=csv,noheader,nounits",
        ])
        .output()
        .ok()?;
    if !output.status.success() {
        return None;
    }
    let raw = String::from_utf8(output.stdout).ok()?;
    let mut list = raw.lines().next()?.split(',').map(str::trim);
    Some(Gpu {
        name: list.next()?.to_string(),
        total: list.next()?.parse().ok()?,
        free: list.next()?.parse().ok()?,
    })
}
fn preference(c: &Connection, key: &str) -> Result<String> {
    Ok(
        c.query_row("SELECT value FROM settings WHERE key=?", [key], |r| {
            r.get(0)
        })
        .optional()?
        .unwrap_or("auto".into()),
    )
}
pub fn enabled(c: &Connection) -> bool {
    preference(c, "computeDevice").is_ok_and(|v| v != "cpu")
}
pub fn local_gpu(root:&Path) -> Option<PathBuf> {
    let dir=components::directory(root).join("cuda13");
    has(&dir,&["onnxruntime/capi/onnxruntime_providers_cuda.dll","nvidia/cudnn/bin/cudnn64_9.dll",
        "nvidia/cu13/bin/x86_64/cudart64_13.dll"]).then_some(dir)
}
pub fn available_gpu(root:&Path) -> Option<PathBuf> {
    local_gpu(root).filter(|_|query().is_some_and(|gpu|gpu.free>=2200))
}
pub fn manga_cuda(root:&Path) -> Option<PathBuf> {
    if let Some(dir)=available_gpu(root) {return Some(dir);}
    let base = crate::portable::directory().ok()?;
    let dir = base.join("CUDA");
    (runtime(&base)
        && has(&dir, &["detector.onnx", "runtime/Scripts/python.exe"])
        && query()?.free >= 2200)
        .then_some(dir)
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Audio {
    Cpu,
    Kitsune(u32),
    Kanaria(u32),
}
use Audio::*;
impl Audio {
    pub fn label(self) -> &'static str {
        match self {
            Cpu => "Kitsune · CPU",
            Kitsune(_) => "Kitsune · CUDA",
            Kanaria(_) => "Kanaria · CUDA",
        }
    }
    pub fn available(self, dir: &Path) -> bool {
        // SubThx fetches absent files on its own. Never invoke it if a model is incomplete.
        let models = dir.join("models");
        if !has(dir, &["subthx.exe"])
            || !has(
                &models,
                &[
                    "firered_vad.onnx",
                    "firered_vad_cmvn.json",
                    "pyannote-vad/bilstm.onnx",
                    "pyannote-vad/sincnet.onnx",
                    "ja-punct/vocab.txt",
                ],
            )
        {
            return false;
        }
        if self != Cpu
            && (!has(
                dir,
                &[
                    "onnxruntime_providers_cuda.dll",
                    "onnxruntime_providers_shared.dll",
                ],
            ) || !has(
                &models,
                &[
                    "pyannote-vad/bilstm.fp16.onnx",
                    "pyannote-vad/sincnet.fp16.onnx",
                    "firered_vad.fp16.onnx",
                    "ja-punct/punct.fp16.onnx",
                ],
            ))
        {
            return false;
        }
        match self {
            Kanaria(_) => has(
                &models.join("kanaria-v1.0"),
                &[
                    "encoder.fp16.onnx",
                    "decoder.onnx",
                    "joiner.argmax.onnx",
                    "tokens.txt",
                ],
            ),
            _ => {
                has(
                    &models,
                    &[
                        "nemo80_fbanks.npy",
                        "kitsune-p0.05b/tokenizer.json",
                        "kitsune-p0.05b/config.json",
                        if self == Cpu {
                            "kitsune-p0.05b/model.int8.onnx"
                        } else {
                            "kitsune-p0.05b/model.mixed16b.onnx"
                        },
                    ],
                ) && (self != Cpu || has(&models, &["ja-punct/punct.int8.onnx"]))
            }
        }
    }
    pub fn apply(self, cmd: &mut Command, dir: &Path) -> Result<()> {
        ensure!(
            self.available(dir),
            "Modelo local incompleto. Confira a pasta Motores."
        );
        if let Kitsune(batch) | Kanaria(batch) = self {
            let base = dir.parent().context("Pasta de motores")?;
            configure(cmd, base)?;
            cmd.args([
                "--device",
                "cuda",
                "--batch-size",
                &batch.to_string(),
                "--cuda-dir",
            ])
            .arg(&libraries(base)[0]);
        } else {
            cmd.args(["--device", "cpu"]);
        }
        cmd.args([
            "--asr",
            if matches!(self, Kanaria(_)) {
                "kanaria-v1.0"
            } else {
                "kitsune-p0.05b"
            },
            "--models",
        ])
        .arg(dir.join("models"));
        Ok(())
    }
}
fn choose(free: u32, quality: bool, kanaria: bool, kitsune: bool) -> Audio {
    if quality && kanaria && free >= 3000 {
        Kanaria(if free >= 4700 { 12 } else { 4 })
    } else if kitsune && free >= 2000 {
        Kitsune(if free >= 4700 {
            24
        } else if free >= 3200 {
            12
        } else {
            4
        })
    } else {
        Cpu
    }
}
pub fn audio(c: &Connection, dir: &Path, book: bool) -> Audio {
    if !enabled(c) || !dir.parent().is_some_and(runtime) {
        return Cpu;
    }
    let quality = match preference(c, "speechModel").as_deref() {
        Ok("kanaria") => true,
        Ok("kitsune") => false,
        _ => !book,
    };
    choose(
        query().unwrap_or_default().free,
        quality,
        Kanaria(1).available(dir),
        Kitsune(1).available(dir),
    )
}

pub fn status(root: &Path, c: &mut Connection, p: &Value) -> Result<Value> {
    if let Some(device) = p["device"].as_str() {
        let model = required(p, "model")?;
        ensure!(
            matches!(device, "auto" | "cpu") && matches!(model, "auto" | "kitsune" | "kanaria"),
            "Configuração inválida"
        );
        let tx = c.transaction()?;
        tx.execute(
            "INSERT OR REPLACE INTO settings VALUES('computeDevice',?),('speechModel',?)",
            params![device, model],
        )?;
        tx.commit()?;
    }
    let base = crate::portable::directory()?;
    let dir = subthx(root)?;
    let audio_ready = dir.parent().is_some_and(runtime) && Cpu.available(&dir);
    let gpu = query().unwrap_or_default();
    let ready = runtime(&base) && gpu.total > 0;
    let local=local_gpu(root).is_some() && gpu.total>0;
    Ok(json!({"name":gpu.name,"total":gpu.total,"free":gpu.free,
        "local":local,"alignment":(local && components::directory(root).join("alignment/forced_aligner.onnx").is_file()) || (ready && base.join("Alinhamento/forced_aligner.onnx").is_file()),
        "manga":has(&manga_models(root), &["model.onnx","vocab.json"]) && (local || (ready&&has(&base,&["CUDA/detector.onnx","CUDA/runtime/Scripts/python.exe"]))),
        "kanaria":audio_ready&&gpu.total>0&&Kanaria(1).available(&dir),"kitsune":audio_ready&&gpu.total>0&&Kitsune(1).available(&dir),
        "device":preference(c,"computeDevice")?,"model":preference(c,"speechModel")?}))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn batches_keep_headroom() {
        assert_eq!(choose(5500, true, true, true), Kanaria(12));
        assert_eq!(choose(5500, false, true, true), Kitsune(24));
        assert_eq!(choose(3500, true, true, true), Kanaria(4));
        assert_eq!(choose(2500, true, true, true), Kitsune(4));
        assert_eq!(choose(1700, true, true, true), Cpu);
        assert_eq!(choose(5500, true, false, false), Cpu);
    }
}
