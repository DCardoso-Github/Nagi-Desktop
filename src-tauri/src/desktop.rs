//! A window owns its player. Audio handoff is serialized across all webviews.
use super::*;
use std::sync::{Mutex, mpsc};
use std::time::Duration;
use tauri::Emitter;

pub fn tool(app: &tauri::AppHandle, p: &Value) -> Result<Value> {
    let (label, title, width) = match required(p, "page")? {
        "Cartões" => ("cards", "Explorador de cartões", 1350.),
        "Dicionários" => ("dictionary", "Dicionários", 1020.),
        "Revisão" => {
            let main = app.get_webview_window("main").context("Abra a janela principal do Nagi.")?;
            main.unminimize()?;
            main.set_focus()?;
            main.emit_to("main", "nagi-review-card", required(p,"card")?)?;
            return Ok(Value::Null);
        }
        _ => bail!("Janela desconhecida"),
    };
    let seed = text(p, "seed");
    if let Some(win) = app.get_webview_window(label) {
        win.unminimize()?;
        win.set_focus()?;
        if !seed.is_empty() {
            win.emit_to(label, "nagi-query", seed)?;
        }
    } else {
        let options = json!({"label":label,"seed":seed,"title":title});
        tauri::WebviewWindowBuilder::new(app, label, tauri::WebviewUrl::App("index.html".into()))
            .title(format!("{title} · Nagi"))
            .inner_size(width, 810.)
            .min_inner_size(760., 510.)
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
    if let Some(win) = app.get_webview_window(&label) {
        win.unminimize()?;
        win.set_focus()?;
        if let Some(pos) = p["position"].as_f64() {
            win.emit_to(label.as_str(), "nagi-position", pos)?;
        }
    } else {
        let opts = json!({"id":id, "position":p["position"].as_f64()});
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
}
impl Playback {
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
    ack: Mutex<Option<Pending>>,
}
impl Audio {
    pub fn release(&self, app: &tauri::AppHandle, label: &str, key: Option<&str>) {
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
                let lane = self.lane.lock().unwrap();
                return Ok(json!(
                    lane.active
                        .as_ref()
                        .map_or(p["reading"] == true, |a| !a.preview && a.label == label)
                ));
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
