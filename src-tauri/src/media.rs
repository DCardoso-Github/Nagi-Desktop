use super::{Value, text};
use anyhow::{Context, Result, bail, ensure};
use base64::{Engine, engine::general_purpose::STANDARD};
use sha2::{Digest, Sha256};
use std::{
    fs,
    path::{Path, PathBuf},
    process::Command,
};
use uuid::Uuid;

pub fn program(name: &str) -> PathBuf {
    let stem = name.strip_suffix(".exe").unwrap_or(name);
    if matches!(stem, "ffmpeg" | "ffprobe" | "7z" | "mpv") {
        if let Ok(base) = super::accelerator::engines() {
            let exe = base.join("Core").join(format!("{stem}.exe"));
            if exe.is_file() || !cfg!(debug_assertions) {
                return exe;
            }
        }
    }
    PathBuf::from(name)
}
pub fn cmd(name: &str) -> Command {
    let mut c = Command::new(program(name));
    // Transcribers launch their own ffmpeg and ffprobe children.
    if let Ok(path) = super::accelerator::child_path([]) {
        c.env("PATH", path);
    }
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        c.creation_flags(0x08000000);
    }
    c
}
pub fn verify_file(raw: &str, allowed: &[&str]) -> Result<PathBuf> {
    let p = Path::new(raw);
    ensure!(
        p.is_absolute()
            && p.is_file()
            && p.extension()
                .and_then(|s| s.to_str())
                .is_some_and(|e| allowed.contains(&e.to_ascii_lowercase().as_str())),
        "Arquivo ausente ou formato incompatível"
    );
    Ok(p.to_owned())
}
pub fn clip(
    root: &Path,
    input: &Path,
    start: f64,
    end: f64,
    frame: bool,
    audio: u64,
) -> Result<String> {
    ensure!(
        start.is_finite() && end.is_finite() && start >= 0. && end > start && end - start <= 90.,
        "Trecho de áudio inválido"
    );
    if !frame {
        return super::speech::extract(root, input, start, end, audio, false);
    }
    let target = root.join("media").join(format!("{}.jpg", Uuid::new_v4()));
    let at = if end - start > 0.002 { (start + end) / 2. } else { start };
    let mut proc = cmd("ffmpeg");
    proc.args(["-nostdin","-hide_banner","-loglevel","error","-ss",&format!("{at:.4}"),"-i"])
        .arg(input).args(["-map","0:v:0","-frames:v","1","-vf","scale=min(1600\\,iw):-2:flags=lanczos","-q:v","2"]);
    let result = proc
        .arg(&target)
        .output()
        .context("O FFmpeg não está disponível")?;
    if !result.status.success() || !target.is_file() {
        let _ = fs::remove_file(&target);
        bail!("Não foi possível recortar a mídia. Confira a faixa e o intervalo.")
    }
    Ok(target.to_string_lossy().into_owned())
}
pub fn save_image(root: &Path, data: &str) -> Result<String> {
    let payload = data
        .strip_prefix("data:image/jpeg;base64,")
        .context("Imagem inválida")?;
    ensure!(payload.len() <= 8_000_000, "Imagem grande demais");
    let bytes = STANDARD.decode(payload)?;
    ensure!(bytes.starts_with(&[255, 216, 255]), "JPEG inválido");
    let path = root
        .join("media")
        .join(format!("{:x}.jpg", Sha256::digest(&bytes)));
    if !path.exists() {
        fs::write(&path, bytes)?;
    }
    Ok(path.to_string_lossy().into_owned())
}
pub fn sound_file(root: &Path, raw: &str) -> Result<String> {
    let f = verify_file(
        raw,
        &["wav", "mp3", "flac", "ogg", "opus", "m4a", "m4b", "aac"],
    )?;
    let path = root.join("media").join(format!("{}.wav", Uuid::new_v4()));
    let status = cmd("ffmpeg")
        .args(["-nostdin", "-loglevel", "error", "-i"])
        .arg(f)
        .args(["-vn", "-ac", "1", "-ar", "24000", "-t", "90"])
        .arg(&path)
        .output()?;
    ensure!(status.status.success(), "Áudio incompatível");
    Ok(path.to_string_lossy().into_owned())
}
pub fn prepare(
    root: &Path,
    v: &Value,
    path: &str,
    kind: &str,
    previous: &str,
) -> Result<(String, bool, String, String, bool)> {
    fs::create_dir_all(root.join("media"))?;
    let start = v["pos"].as_f64().unwrap_or(0.);
    let end = v["end"].as_f64().unwrap_or(start);
    let mut image = String::new();
    if !text(v, "image").is_empty() {
        image = save_image(root, text(v, "image"))?;
    }
    if !text(v, "imageFile").is_empty() {
        let picture = verify_file(text(v, "imageFile"), &["png", "jpg", "jpeg", "webp"])?;
        image = clip(root, &picture, 0., 0.001, true, 0)?;
    }
    let mut phrase = String::new();
    if let Some(encoded) = v["recording"].as_str().filter(|s| !s.is_empty()) {
        ensure!(encoded.len() <= 4_000_000, "Gravação grande demais");
        let bytes = STANDARD.decode(
            encoded
                .strip_prefix("data:audio/webm;base64,")
                .context("Formato de gravação inválido")?,
        )?;
        ensure!(
            bytes.starts_with(&[0x1a, 0x45, 0xdf, 0xa3])
                && bytes.windows(6).take(4096).any(|w| w == b"A_OPUS"),
            "A gravação precisa ser WebM com áudio Opus."
        );
        let dest = root
            .join("media")
            .join(format!("{:x}.webm", Sha256::digest(&bytes)));
        if !dest.exists() {
            fs::write(&dest, bytes)?;
        }
        phrase = dest.to_string_lossy().into_owned();
    }
    if !path.is_empty() && matches!(kind, "Vídeo" | "Escuta") && end > start {
        let movie = verify_file(
            path,
            &[
                "mp4", "mkv", "webm", "mp3", "flac", "aac", "wav", "m4a", "m4b", "ogg", "opus",
            ],
        )?;
        if image.is_empty() && kind == "Vídeo" {
            image = clip(root, &movie, start, end, true, 0).unwrap_or_default();
        }
        if v["isolateDialogue"]==true {
            let (pcm,log)=super::isolation::render(&movie,start,end,v["audio"].as_u64().unwrap_or(0),true)?;
            phrase=super::speech::encode(root,&pcm,&log,true)?;
        }else{
        phrase = super::speech::extract_with_voice(
            root,
            &movie,
            start,
            end,
            v["audio"].as_u64().unwrap_or(0),
            v["exactClip"] == true,
            v["enhanceVoice"] == true,
        )
        .unwrap_or_default();
        }
    }
    if !text(v, "phraseFile").is_empty() {
        phrase = sound_file(root, text(v, "phraseFile"))?;
    }
    let native = text(v, "wordFile");
    let word = if !native.is_empty() {
        sound_file(root, native)?
    } else if !previous.is_empty() {
        previous.into()
    } else {
        String::new()
    };
    Ok((word, false, image, phrase, false))
}
pub fn timed_text(path: &Path) -> Result<String> {
    ensure!(
        fs::metadata(path)?.len() < 40_000_000,
        "Arquivo de texto grande demais"
    );
    let bytes = fs::read(path)?;
    let txt = match std::str::from_utf8(&bytes) {
        Ok(v) => v.to_owned(),
        Err(_) => {
            let enc = encoding_rs::Encoding::for_bom(&bytes)
                .map(|e| e.0)
                .unwrap_or(encoding_rs::SHIFT_JIS);
            enc.decode(&bytes).0.into_owned()
        }
    };
    Ok(txt)
}
pub fn video_tracks(path: &Path) -> Value {
    let result = cmd("ffprobe")
        .args(["-v", "error", "-show_streams", "-of", "json"])
        .arg(path)
        .output();
    result
        .ok()
        .and_then(|out| serde_json::from_slice::<Value>(&out.stdout).ok())
        .map(|v| v["streams"].clone())
        .unwrap_or_default()
}
pub fn subs(path: &Path, index: u64) -> Result<String> {
    let out = cmd("ffmpeg")
        .args(["-nostdin", "-v", "error", "-i"])
        .arg(path)
        .args(["-map", &format!("0:s:{index}"), "-f", "srt", "-"])
        .output()?;
    ensure!(
        out.status.success(),
        "A faixa não contém uma legenda em texto compatível."
    );
    Ok(String::from_utf8_lossy(&out.stdout).into_owned())
}
