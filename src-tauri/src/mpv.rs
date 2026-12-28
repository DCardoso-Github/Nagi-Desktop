//! Native mpv child under WebView2. Only typed actions cross the app bridge.
use super::*;
use std::{
    fs::{File, OpenOptions},
    io::{BufRead, BufReader, Write},
    process::{Child, Stdio},
    sync::Mutex,
    thread,
    time::Duration,
};
use tauri::Emitter;
use uuid::Uuid;
use windows_sys::Win32::{Foundation::HWND, UI::WindowsAndMessaging::*};

struct Session {
    key: String,
    player: Child,
    pipe: Option<File>,
    base: PathBuf,
}
impl Drop for Session {
    fn drop(&mut self) {
        let _ = self.player.kill();
        let _ = self.player.wait();
    }
}
use std::{
    collections::HashMap,
    sync::{Arc, LazyLock},
};
type Slot = Arc<Mutex<Option<Session>>>;
static PLAYERS: LazyLock<Mutex<HashMap<String, Slot>>> = LazyLock::new(Default::default);
pub fn shutdown(label: &str) {
    let slot = PLAYERS.lock().unwrap().remove(label);
    drop(slot);
}

fn shaders(dir: &Path, preset: &str) -> Result<Vec<String>> {
    let names: &[&str] = match preset {
        "anime" => &["Anime4K_Restore_CNN_Soft_VL", "Anime4K_Upscale_CNN_x2_VL"],
        "line" => &["FSRCNNX_x2_8-0-4-1_LineArt"],
        "sharp" => &["adaptive-sharpen"],
        "" | "off" => &[],
        _ => bail!("Filtro inválido"),
    };
    names
        .iter()
        .map(|n| {
            let path = dir.join("shaders").join(format!("{n}.glsl"));
            ensure!(path.is_file(), "Shader {n} não instalado ao lado do mpv.");
            Ok(path.to_string_lossy().into_owned())
        })
        .collect()
}
fn write(s: &mut Session, cmd: Value) -> Result<()> {
    let line = format!("{}\n", json!({"command":cmd}));
    s.pipe
        .as_mut()
        .context("mpv desconectado")?
        .write_all(line.as_bytes())?;
    Ok(())
}
// mpv creates its own child for --wid. WebView2 must keep input and paint above it.
fn lower(parent: HWND, pid: u32) -> bool {
    unsafe {
        let mut child = GetWindow(parent, GW_CHILD);
        while !child.is_null() {
            let mut id = 0;
            GetWindowThreadProcessId(child, &mut id);
            if id == pid {
                return SetWindowPos(
                    child,
                    HWND_BOTTOM,
                    0,
                    0,
                    0,
                    0,
                    SWP_NOACTIVATE | SWP_NOMOVE | SWP_NOSIZE | SWP_ASYNCWINDOWPOS,
                ) != 0;
            }
            child = GetWindow(child, GW_HWNDNEXT);
        }
    }
    false
}
fn start(app: &tauri::AppHandle, label: &str, p: &Value, key: String) -> Result<Session> {
    let root = app.state::<PathBuf>();
    let (path, kind, _) = data::work(&data::open(&root)?, required(p, "id")?)?;
    ensure!(kind == "Vídeo", "Escolha um vídeo.");
    let input = media::verify_file(
        &path,
        &["mp4", "mkv", "webm", "mov", "avi", "m4v", "ts", "m2ts"],
    )?;
    let mpv = media::program("mpv.exe");
    let base = if mpv.is_absolute() {
        ensure!(
            mpv.is_file(),
            "Player local ausente. Reinstale o pacote de mídia do Nagi."
        );
        mpv.parent().unwrap().to_path_buf()
    } else {
        std::env::split_paths(&std::env::var_os("PATH").unwrap_or_default())
            .find(|dir| dir.is_absolute() && dir.join("mpv.exe").is_file())
            .context("Prepare o player local do Nagi.")?
    };
    let win = app
        .get_webview_window(label)
        .context("Janela indisponível")?;
    let hwnd = win.hwnd()?.0;
    let pipe = format!(r"\\.\pipe\nagi-{}", Uuid::new_v4());
    let mut cmd = media::cmd(&base.join("mpv.exe").to_string_lossy());
    cmd.args([
        "--no-config",
        "--load-scripts=no",
        "--ytdl=no",
        "--no-osc",
        "--no-input-default-bindings",
        "--input-vo-keyboard=no",
        "--input-cursor=no",
        "--no-terminal",
        "--no-border",
        "--keep-open=yes",
        "--pause=yes",
        "--audio-file-auto=no",
        "--sub-auto=no",
        "--sid=no",
        "--osd-level=0",
        "--hwdec=auto-safe",
        "--vo=gpu-next",
        "--gpu-api=d3d11",
    ])
    .arg(format!("--wid={}", hwnd as usize))
    .arg(format!("--input-ipc-server={pipe}"))
    .arg(format!(
        "--start={:.4}",
        p["time"].as_f64().unwrap_or(0.).max(0.)
    ))
    .arg(format!(
        "--aid={}",
        p["track"].as_u64().unwrap_or(0).min(1024) + 1
    ));
    // Limit peaks in the decoded stream, before mpv applies the user's volume.
    if p["normalize"] == true {
        cmd.arg("--af=lavfi=[dynaudnorm=f=80:g=5:p=0.92:m=6:r=0.17:b=1:t=0.006]");
    }
    for file in shaders(&base, text(p, "filter"))? {
        cmd.arg(format!("--glsl-shaders-append={file}"));
    }
    #[cfg(debug_assertions)]
    if std::env::var_os("NAGI_TEST_HIDDEN").is_some() {
        cmd.arg("--ao=null")
            .arg(format!("--log-file={}", root.join("mpv.log").display()));
    }
    let player = cmd
        .arg("--")
        .arg(input)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn()?;
    let mut s = Session {
        key: key.clone(),
        player,
        pipe: None,
        base,
    };
    let mut found = false;
    for _ in 0..400 {
        if s.player.try_wait()?.is_some() {
            bail!("O mpv não conseguiu abrir este arquivo.")
        }
        if s.pipe.is_none() {
            s.pipe = OpenOptions::new().read(true).write(true).open(&pipe).ok();
        }
        if s.pipe.is_some() && lower(hwnd, s.player.id()) {
            found = true;
            break;
        }
        thread::sleep(Duration::from_millis(20));
    }
    ensure!(found, "Não foi possível incorporar a janela do mpv.");
    win.set_background_color(Some(tauri::window::Color(0, 0, 0, 0)))?;
    for (n, name) in [
        "duration",
        "time-pos",
        "pause",
        "eof-reached",
        "aid",
        "audio-codec-name",
        "video-params/w",
        "video-params/h",
    ]
    .iter()
    .enumerate()
    {
        write(&mut s, json!(["observe_property", n, name]))?;
    }
    // Synchronous Windows handles serialize reads with writes. Use a second
    // client for controls, so a paused video never holds up a seek or shutdown.
    let read = s.pipe.take().unwrap();
    s.pipe = Some(OpenOptions::new().read(true).write(true).open(&pipe)?);
    write(&mut s, json!(["disable_event", "all"]))?;
    let mut reply = String::new();
    BufReader::new(s.pipe.as_ref().unwrap()).read_line(&mut reply)?;
    let a = app.clone();
    let owner = label.to_owned();
    thread::spawn(move || {
        for line in BufReader::new(read).lines().map_while(Result::ok) {
            if let Ok(v) = serde_json::from_str::<Value>(&line) {
                if v["event"] == "property-change" && !v["data"].is_null() {
                    let _ = a.emit_to(
                        owner.as_str(),
                        "mpv-state",
                        json!({"key":key,"name":v["name"],"value":v["data"]}),
                    );
                }
            }
        }
        let _ = a.emit_to(
            owner.as_str(),
            "mpv-state",
            json!({"key":key,"name":"closed"}),
        );
    });
    Ok(s)
}
pub fn handle(app: &tauri::AppHandle, label: &str, p: &Value) -> Result<Value> {
    let op = required(p, "op")?;
    if op == "frame" {
        let root = app.state::<PathBuf>();
        let (path, kind, _) = data::work(&data::open(&root)?, required(p, "id")?)?;
        ensure!(kind == "Vídeo", "Vídeo indisponível");
        let mut frame_time = p["time"].as_f64().context("Instante ausente")?;
        ensure!(frame_time.is_finite() && frame_time >= 0., "Instante inválido");
        if p["tile"] == true && frame_time == 0.0 {
            // Older imports may not have duration or chapter information yet.
            if let Ok(out) = media::cmd("ffprobe").args(["-v","error","-show_entries","format=duration","-of","csv=p=0"])
                .arg(&path).output() {
                if let Ok(seconds) = String::from_utf8_lossy(&out.stdout).trim().parse::<f64>() {
                    if seconds.is_finite() && seconds > 0. { frame_time = seconds * 0.35; }
                }
            }
        }
        let mut extract = media::cmd("ffmpeg");
        extract.args([
                "-nostdin",
                "-v",
                "error",
                "-ss",
                &format!("{frame_time:.4}"),
                "-i",
            ])
            .arg(path);
        if p["tile"] == true {
            extract.args(["-map", "0:v:0", "-vf", "scale=min(544\\,iw):-2", "-threads", "1"]);
        } else if p["preview"] == true {
            extract.args(["-map", "0:v:0", "-vf", "scale=min(960\\,iw):-2"]);
        }
        let out = extract.args([
                "-frames:v",
                "1",
                "-f",
                "image2pipe",
                "-vcodec",
                "mjpeg",
                "-q:v",
                "2",
                "-",
            ])
            .output()?;
        ensure!(
            out.status.success() && !out.stdout.is_empty(),
            "Quadro indisponível"
        );
        use base64::Engine;
        return Ok(json!(format!(
            "data:image/jpeg;base64,{}",
            base64::engine::general_purpose::STANDARD.encode(out.stdout)
        )));
    }
    let key = required(p, "key")?;
    let slot = PLAYERS
        .lock()
        .unwrap()
        .entry(label.to_owned())
        .or_default()
        .clone();
    let mut lock = slot
        .lock()
        .map_err(|_| anyhow::anyhow!("mpv indisponível"))?;
    if op == "start" {
        lock.take();
        *lock = Some(start(app, label, p, key.to_owned())?);
        return Ok(json!(true));
    }
    let Some(s) = lock.as_mut().filter(|s| s.key == key) else {
        return Ok(Value::Null);
    };
    if op == "stop" {
        lock.take();
        return Ok(json!(true));
    }
    let v = &p["value"];
    let n = v.as_f64().unwrap_or_default();
    let cmd = match op {
        "time" => json!(["seek", n.max(0.), "absolute+exact"]),
        "volume" => json!(["set_property", "volume", 100. * n.clamp(0., 1.)]),
        "muted" | "pause" => json!([
            "set_property",
            if op == "muted" { "mute" } else { "pause" },
            v == true
        ]),
        "speed" => json!(["set_property", "speed", n.clamp(0.25, 4.)]),
        "track" => json!(["set_property", "aid", v.as_u64().unwrap_or(0).min(1024) + 1]),
        "filter" => json!([
            "set_property",
            "glsl-shaders",
            shaders(&s.base, required(p, "value")?)?
        ]),
        _ => bail!("Controle indisponível"),
    };
    write(s, cmd)?;
    let mut reply = String::new();
    BufReader::new(s.pipe.as_ref().unwrap()).read_line(&mut reply)?;
    let answer: Value = serde_json::from_str(&reply)?;
    ensure!(
        answer["error"] == "success",
        "mpv · {}",
        text(&answer, "error")
    );
    Ok(json!(true))
}
