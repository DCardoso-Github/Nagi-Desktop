//! A window owns its player. Audio handoff is serialized across all webviews.
use super::*;
use std::sync::{Mutex, mpsc};
use std::time::{Duration, Instant};
use tauri::Emitter;

pub fn tool(app: &tauri::AppHandle, p: &Value) -> Result<Value> {
    let (label, title, width) = match required(p, "page")? {
        "Central" => {
            let destination = required(p, "destination")?;
            ensure!(matches!(destination, "home" | "library" | "discover" | "immersion" |
                "review" | "train" | "cards" | "dict" | "progress" | "search" | "tasks" | "settings"));
            crate::tray::restore(app)?;
            app.emit_to("main", "nagi-destination", destination)?;
            return Ok(Value::Null);
        }
        "Capturas" => ("captures", "Capturas da imersão", 660.),
        "Cartões" => ("cards", "Explorador de cartões", 1350.),
        "Dicionários" => ("dictionary", "Dicionários", 1020.),
        "Revisão" => {
            let main = app.get_webview_window("main").context("Abra a janela principal do Nagi.")?;
            crate::tray::restore(app)?;
            main.emit_to("main", "nagi-review-card", required(p,"card")?)?;
            return Ok(Value::Null);
        }
        _ => bail!("Janela desconhecida"),
    };
    let seed = text(p, "seed");
    if let Some(win) = app.get_webview_window(label) {
        win.unminimize()?;
        win.set_focus()?;
        if label == "captures" || !seed.is_empty() {
            win.emit_to(label, "nagi-query", seed)?;
        }
    } else {
        let options = json!({"label":label,"seed":seed,"title":title});
        tauri::WebviewWindowBuilder::new(app, label, tauri::WebviewUrl::App("index.html".into()))
            .title(format!("{title} · Nagi"))
            .inner_size(width, 810.)
            .min_inner_size(if label == "captures" { 420. } else { 760. }, 510.)
            .decorations(false)
            .shadow(true)
            .center()
            .initialization_script(format!("window.__NAGI_TOOL__={options};"))
            .build()?;
    }
    Ok(json!(label))
}

pub fn open(app: &tauri::AppHandle, p: &Value) -> Result<Value> {
    let id = required(p, "id")?;
    let db = data::open(app.state::<PathBuf>().inner())?;
    let title: String = db.query_row(
        "SELECT title FROM works WHERE id=? AND kind!='Estudo'",
        [id],
        |r| r.get(0),
    )?;
    use sha2::{Digest, Sha256};
    let label = format!("reader-{:x}", Sha256::digest(id.as_bytes()));
    let play = p["play"] == true;
    if let Some(win) = app.get_webview_window(&label) {
        win.unminimize()?;
        win.set_focus()?;
        if play { win.emit_to(label.as_str(), "nagi-play", ())?; }
        if let Some(pos) = p["position"].as_f64() {
            win.emit_to(label.as_str(), "nagi-position", pos)?;
        }
    } else {
        let opts = json!({"id":id, "position":p["position"].as_f64(), "play":play});
        let hidden = cfg!(debug_assertions) && std::env::var_os("NAGI_TEST_HIDDEN").is_some();
        tauri::WebviewWindowBuilder::new(app, &label, tauri::WebviewUrl::App("index.html".into()))
            .title(format!("{title} · Nagi"))
            .inner_size(1140., 760.)
            .min_inner_size(560., 420.)
            .decorations(false)
            .shadow(true)
            .center()
            .visible(!hidden)
            .initialization_script(format!("window.__NAGI_READER__={opts};"))
            .build()?;
    }
    Ok(json!(label))
}

#[derive(Clone, Debug, PartialEq)]
struct Owner {
    label: String,
    key: String,
    preview: bool,
}
#[derive(Default)]
struct Playback {
    active: Option<Owner>,
    resume: Option<Owner>,
    last_credit: Option<Instant>,
}
impl Playback {
    // Two readers may tick at different offsets in the same second. Never
    // credit the overlap twice, including when playback changes windows.
    fn credit(&mut self, label: &str, reading: bool, elapsed: f64, now: Instant) -> f64 {
        let owns_time = self.active.as_ref().map_or(reading, |a| !a.preview && a.label == label);
        if !owns_time || !elapsed.is_finite() || elapsed <= 0.0 {
            return 0.0;
        }
        let mut seconds = elapsed.min(2.0);
        if let Some(last) = self.last_credit {
            seconds = seconds.min(now.saturating_duration_since(last).as_secs_f64());
        }
        self.last_credit = Some(now);
        seconds
    }
    fn grant(&mut self, next: Owner, interrupted: bool) {
        if !next.preview {
            self.resume = None;
        } else if self.active.as_ref().is_some_and(|a| !a.preview) {
            self.resume = self.active.take().filter(|_| interrupted);
        }
        self.active = Some(next);
    }
    fn release(&mut self, label: &str, key: Option<&str>) -> Option<Owner> {
        let matches = |a: &Owner| a.label == label && key.is_none_or(|k| k == a.key);
        if self.resume.as_ref().is_some_and(matches) {
            self.resume = None;
        }
        if self.active.as_ref().is_some_and(matches) {
            self.active = self.resume.take();
            return self.active.clone();
        }
        None
    }
}
type Pending = (String, String, mpsc::Sender<bool>);
#[derive(Default)]
pub struct Audio {
    lane: Mutex<Playback>,
    recording: Mutex<std::collections::HashMap<String,String>>,
    ack: Mutex<Option<Pending>>,
}
impl Audio {
    pub fn recording(&self, label: &str, id: &str) {
        self.recording.lock().unwrap().insert(label.into(), id.into());
    }
    pub fn in_use(&self, id: &str) -> bool {
        self.recording.lock().unwrap().values().any(|s| s == id)
    }
    pub fn release(&self, app: &tauri::AppHandle, label: &str, key: Option<&str>) {
        if key.is_none() {
            self.recording.lock().unwrap().remove(label);
        }
        let mut lane = self.lane.lock().unwrap();
        if let Some(target) = lane.release(label, key) {
            if app.get_webview_window(&target.label).is_none()
                || app
                    .emit_to(target.label.as_str(), "nagi-resume", &target.key)
                    .is_err()
            {
                lane.active = None;
            }
        }
    }
    pub fn handle(&self, app: &tauri::AppHandle, label: &str, p: &Value) -> Result<Value> {
        let key = text(p, "key");
        match text(p, "op") {
            "ack" => {
                let mut pending = self.ack.lock().unwrap();
                if pending
                    .as_ref()
                    .is_some_and(|(l, k, _)| l == label && k == key)
                {
                    let _ = pending.take().unwrap().2.send(p["playing"] == true);
                }
            }
            "release" => self.release(app, label, Some(key)),
            "tick" => {
                let mut lane = self.lane.lock().unwrap();
                return Ok(json!(lane.credit(label, p["reading"] == true,
                    p["elapsed"].as_f64().unwrap_or(0.0), Instant::now())));
            }
            "claim" => {
                let mut lane = self.lane.lock().unwrap();
                let mut interrupted = false;
                if let Some(prev) = &lane.active {
                    if prev.label == label && prev.key == key {
                        return Ok(json!(true));
                    }
                    if app.get_webview_window(&prev.label).is_some() {
                        let (tx, rx) = mpsc::channel();
                        *self.ack.lock().unwrap() =
                            Some((prev.label.clone(), prev.key.clone(), tx));
                        app.emit_to(prev.label.as_str(), "nagi-yield", &prev.key)?;
                        let result = rx.recv_timeout(Duration::from_secs(4));
                        self.ack.lock().unwrap().take();
                        interrupted = result.context("A janela anterior não confirmou a pausa.")?;
                    }
                }
                lane.grant(
                    Owner {
                        label: label.into(),
                        key: key.into(),
                        preview: p["preview"] == true,
                    },
                    interrupted,
                );
            }
            _ => bail!("Controle de áudio desconhecido"),
        }
        Ok(json!(true))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn source(label: &str, key: &str, preview: bool) -> Owner {
        Owner {
            label: label.into(),
            key: key.into(),
            preview,
        }
    }
    #[test]
    fn overlapping_ticks_only_count_the_unclaimed_time() {
        let mut p = Playback::default();
        let at = Instant::now();
        assert_eq!(p.credit("book", true, 1.0, at), 1.0);
        p.grant(source("video", "1", false), false);
        assert_eq!(p.credit("book", true, 1.0, at + Duration::from_millis(200)), 0.0);
        assert_eq!(p.credit("video", false, 1.0, at + Duration::from_millis(250)), 0.25);
        p.grant(source("main", "2", true), true);
        assert_eq!(p.credit("main", true, 1.0, at + Duration::from_secs(1)), 0.0);
        p.release("main", Some("2"));
        assert_eq!(p.credit("video", false, 40.0, at + Duration::from_secs(50)), 2.0);
    }
    #[test]
    fn only_the_last_preview_resumes_the_interrupted_reader() {
        let mut p = Playback::default();
        let book = source("book", "1", false);
        p.grant(book.clone(), false);
        p.grant(source("main", "2", true), true);
        p.grant(source("main", "3", true), true);
        assert_eq!(p.release("main", Some("2")), None);
        assert_eq!(p.release("main", Some("3")), Some(book));
    }
    #[test]
    fn switching_or_pausing_cancels_resume() {
        for switch in [true, false] {
            let mut p = Playback::default();
            p.grant(source("video", "1", false), false);
            p.grant(source("main", "2", true), true);
            if switch {
                p.grant(source("novel", "3", false), true)
            } else {
                p.release("video", Some("1"));
            }
            assert_eq!(p.release("main", Some("2")), None);
            assert_eq!(p.active.is_some(), switch);
        }
    }
}
