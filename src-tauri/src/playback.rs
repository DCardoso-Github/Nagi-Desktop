//! WebView2 may render MKV video while silently dropping its only audio stream.
//! Keep the study source intact and put prepared playback files outside backups.
use super::*;
use sha2::{Digest, Sha256};
use std::{
    fs,
    io::{BufRead, BufReader},
    process::Stdio,
    sync::Mutex,
};
use tauri::Emitter;
use uuid::Uuid;

fn tracks<'a>(streams: &'a Value, kind: &'a str) -> impl Iterator<Item = &'a Value> {
    streams
        .as_array()
        .into_iter()
        .flatten()
        .filter(move |s| s["codec_type"] == kind)
}

#[derive(PartialEq, Debug)]
enum Plan {
    Direct,
    Remux,
    Encode,
}

fn plan(ext: &str, streams: &Value, video: bool, track: usize, force: bool) -> Result<Plan> {
    let count = tracks(streams, "audio").count();
    ensure!(
        track < count || (video && track == 0 && count == 0),
        "Faixa de áudio inexistente."
    );
    let audio = tracks(streams, "audio").nth(track);
    let codec = audio.map(|a| text(a, "codec_name")).unwrap_or("");
    if !video {
        return Ok(if !force && count == 1 {
            Plan::Direct
        } else {
            Plan::Remux
        });
    }
    let picture = tracks(streams, "video")
        .find(|s| s["disposition"]["attached_pic"] != 1)
        .context("Vídeo sem imagem reproduzível.")?;
    let h264 = picture["codec_name"] == "h264"
        && matches!(text(picture, "pix_fmt"), "yuv420p" | "yuvj420p");
    let webm = ext == "webm"
        && matches!(text(picture, "codec_name"), "vp8" | "vp9" | "av1")
        && matches!(codec, "" | "opus" | "vorbis");
    if !force
        && count <= 1
        && (webm || (ext == "mp4" && h264 && matches!(codec, "" | "aac" | "mp3")))
    {
        Ok(Plan::Direct)
    } else if !force && h264 {
        Ok(Plan::Remux)
    } else {
        Ok(Plan::Encode)
    }
}

fn build(
    input: &Path,
    dest: &Path,
    streams: &Value,
    track: usize,
    video: bool,
    how: &Plan,
    progress: impl Fn(f64),
) -> Result<()> {
    let mut cmd = media::cmd("ffmpeg");
    cmd.args(["-nostdin", "-v", "error", "-progress", "pipe:1", "-i"])
        .arg(input);
    if video {
        cmd.args(["-map", "0:V:0"]);
        if *how == Plan::Remux {
            cmd.args(["-c:v", "copy"]);
        } else {
            cmd.args([
                "-c:v",
                "libx264",
                "-preset",
                "veryfast",
                "-crf",
                "19",
                "-vf",
                "pad=ceil(iw/2)*2:ceil(ih/2)*2",
                "-pix_fmt",
                "yuv420p",
            ]);
        }
    }
    let audio = tracks(streams, "audio").nth(track);
    if let Some(a) = audio {
        cmd.args(["-map", &format!("0:a:{track}")]);
        if a["codec_name"] == "aac"
            && a["profile"] == "LC"
            && a["channels"].as_u64().unwrap_or(6) <= 2
            && *how != Plan::Encode
        {
            cmd.args(["-c:a", "copy"]);
        } else {
            cmd.args(["-c:a", "aac", "-b:a", "192k", "-ac", "2", "-ar", "48000"]);
        }
    }
    let mut child = cmd
        .args([
            "-sn",
            "-dn",
            "-map_chapters",
            "-1",
            "-movflags",
            "+faststart",
        ])
        .arg(dest)
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .context("Não foi possível iniciar o FFmpeg.")?;
    for line in BufReader::new(child.stdout.take().unwrap())
        .lines()
        .map_while(Result::ok)
    {
        if let Some(us) = line
            .strip_prefix("out_time_us=")
            .and_then(|s| s.parse::<u64>().ok())
        {
            progress(us as f64 / 1_000_000.);
        }
    }
    let status = child.wait()?;
    ensure!(
        status.success(),
        "Não foi possível preparar a mídia. Confira o espaço livre ou abra no mpv."
    );
    let check = media::video_tracks(dest);
    ensure!(
        !video || tracks(&check, "video").any(|s| s["codec_name"] == "h264"),
        "Não foi possível preparar o vídeo."
    );
    ensure!(
        audio.is_none() || tracks(&check, "audio").any(|s| s["codec_name"] == "aac"),
        "Não foi possível preparar o áudio."
    );
    Ok(())
}

// Conversions can be expensive and can be requested twice during navigation.
static CONVERSION: Mutex<()> = Mutex::new(());

// Only disposable player products in this dedicated directory are candidates.
fn limit_cache(dir: &Path, active: &Path, limit: u64) -> Result<()> {
    let mut bytes = fs::metadata(active)?.len();
    let mut others = Vec::new();
    for entry in fs::read_dir(dir)?.flatten() {
        let file = entry.path();
        if file == active
            || !entry.file_type()?.is_file()
            || !matches!(
                file.extension().and_then(|x| x.to_str()),
                Some("mp4" | "m4a")
            )
            || !file
                .file_stem()
                .and_then(|x| x.to_str())
                .is_some_and(|x| x.len() == 64 && x.bytes().all(|b| b.is_ascii_hexdigit()))
        {
            continue;
        }
        let meta = entry.metadata()?;
        bytes += meta.len();
        others.push((meta.modified()?, file, meta.len()));
    }
    others.sort();
    for (_, path, len) in others {
        if bytes <= limit {
            break;
        }
        if fs::remove_file(path).is_ok() {
            bytes -= len;
        }
    }
    Ok(())
}

pub fn prepare(
    root: &Path,
    c: &Connection,
    p: &Value,
    app: Option<&tauri::AppHandle>,
) -> Result<Value> {
    let key = required(p, "id")?;
    let (path, kind, _) = data::work(c, key)?;
    ensure!(
        matches!(kind.as_str(), "Vídeo" | "Escuta"),
        "Obra sem reprodução de mídia."
    );
    let video = kind == "Vídeo";
    let input = Path::new(&path);
    let track = p["track"].as_u64().unwrap_or(0) as usize;
    let streams = media::video_tracks(input);
    let suffix = input
        .extension()
        .unwrap_or_default()
        .to_string_lossy()
        .to_lowercase();
    let how = plan(&suffix, &streams, video, track, p["force"] == true)?;
    let output = if how == Plan::Direct {
        input.to_path_buf()
    } else {
        let dir = root.join("prepared/player");
        fs::create_dir_all(&dir)?;
        let sig = library::signature(input)?;
        let hash = Sha256::digest(format!("{path}\0{sig}\0{track}\0{how:?}").as_bytes());
        let ext = if video { "mp4" } else { "m4a" };
        let file = dir.join(format!("{hash:x}.{ext}"));
        let _guard = CONVERSION
            .lock()
            .map_err(|_| anyhow::anyhow!("Conversão indisponível"))?;
        if !file.is_file() {
            let tmp = dir.join(format!("{}.{ext}", Uuid::new_v4()));
            let result = (|| -> Result<()> {
                build(input, &tmp, &streams, track, video, &how, |seconds| {
                    if let Some(app) = app {
                        let _ = app.emit("playback-progress", json!({"id":key,"seconds":seconds}));
                    }
                })?;
                ensure!(
                    sig == library::signature(input)?,
                    "O arquivo mudou durante a leitura."
                );
                if !file.exists() {
                    fs::rename(&tmp, &file)?;
                }
                Ok(())
            })();
            let _ = fs::remove_file(&tmp);
            result?;
            let _ = limit_cache(&dir, &file, 4 * 1024 * 1024 * 1024);
        } else if let Ok(handle) = fs::OpenOptions::new().write(true).open(&file) {
            let _ = handle.set_modified(std::time::SystemTime::now());
        }
        file
    };
    if let Some(a) = app {
        a.asset_protocol_scope().allow_file(&output)?;
    }
    Ok(json!(output))
}

pub fn launch(c: &Connection, p: &Value) -> Result<Value> {
    let (file, kind, side) = data::work(c, required(p, "id")?)?;
    ensure!(kind == "Vídeo", "Escolha um vídeo.");
    let input = media::verify_file(&file, &["mp4", "mkv", "webm"])?;
    let streams = media::video_tracks(&input);
    let mut cmd = media::cmd("mpv.exe");
    cmd.args([
        "--no-config",
        "--fs",
        "--sub-auto=no",
        "--audio-file-auto=no",
    ])
    .arg(format!(
        "--start={:.3}",
        p["position"].as_f64().unwrap_or_default().max(0.)
    ))
    .arg(format!(
        "--sub-delay={:.3}",
        p["delay"].as_f64().unwrap_or_default()
    ))
    .arg(format!(
        "--sub-speed={:.9}",
        p["subRate"].as_f64().unwrap_or(1.).clamp(0.9, 1.1)
    ));
    if tracks(&streams, "audio").count() > 0 {
        let n = p["track"].as_u64().unwrap_or_default();
        ensure!(
            n < tracks(&streams, "audio").count() as u64,
            "Áudio indisponível."
        );
        cmd.arg(format!("--aid={}", n + 1));
    }
    if let Some(n) = p["sub"].as_u64() {
        ensure!(
            n < tracks(&streams, "subtitle").count() as u64,
            "Legenda indisponível."
        );
        cmd.arg(format!("--sid={}", n + 1));
    } else if p["sub"] == "external" {
        let sub = media::verify_file(&side, &["srt", "vtt", "ass"])?;
        cmd.arg(format!("--sub-file={}", sub.display()));
    } else {
        cmd.arg("--sid=no");
    }
    let mut child = cmd
        .arg("--")
        .arg(input)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn()
        .context("Não foi possível abrir o mpv. Confira se mpv.exe está no PATH.")?;
    std::thread::spawn(move || {
        let _ = child.wait();
    });
    Ok(json!(true))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn cache_only_evicts_old_generated_files() -> Result<()> {
        let dir = std::env::temp_dir().join(Uuid::new_v4().to_string());
        fs::create_dir(&dir)?;
        let active = dir.join(format!("{}.mp4", "a".repeat(64)));
        let old = dir.join(format!("{}.m4a", "b".repeat(64)));
        let source = dir.join("episode.mp4");
        for f in [&active, &old, &source] {
            fs::write(f, b"0123")?
        }
        limit_cache(&dir, &active, 4)?;
        assert!(active.exists() && source.exists() && !old.exists());
        fs::remove_file(active)?;
        fs::remove_file(source)?;
        fs::remove_dir(dir)?;
        Ok(())
    }
    #[test]
    fn single_eac3_needs_conversion_even_if_video_is_playable() -> Result<()> {
        let mut s = json!([{"codec_type":"video","codec_name":"h264","pix_fmt":"yuv420p"},{"codec_type":"audio","codec_name":"eac3"}]);
        assert_eq!(plan("mkv", &s, true, 0, false)?, Plan::Remux);
        assert_eq!(plan("mp4", &s, true, 0, false)?, Plan::Remux);
        s[1]["codec_name"] = json!("aac");
        assert_eq!(plan("mp4", &s, true, 0, false)?, Plan::Direct);
        assert_eq!(plan("mp4", &s, true, 0, true)?, Plan::Encode);
        assert!(plan("mp4", &s, true, 1, false).is_err());
        s.as_array_mut()
            .unwrap()
            .push(json!({"codec_type":"audio","codec_name":"aac"}));
        assert_eq!(plan("mp4", &s, true, 1, false)?, Plan::Remux);
        s[0]["pix_fmt"] = json!("yuv420p10le");
        assert_eq!(plan("mkv", &s, true, 1, false)?, Plan::Encode);
        Ok(())
    }
}
