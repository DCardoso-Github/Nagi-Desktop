use std::sync::{mpsc, Mutex};
use std::thread;
use tauri::Emitter;
use windows_sys::Win32::UI::{Input::KeyboardAndMouse::*, WindowsAndMessaging::*};

struct Binding {
    owner: String,
    stop: mpsc::Sender<()>,
    handle: thread::JoinHandle<()>,
}
static HOTKEYS: Mutex<Option<Binding>> = Mutex::new(None);

// These keys belong only to the window that opened listening practice.
// Registration and cleanup must run on the same Windows thread.
pub fn set(app: &tauri::AppHandle, owner: &str, on: bool) -> Result<(), String> {
    let mut slot = HOTKEYS.lock().map_err(|_| "Atalhos indisponíveis")?;
    if let Some(current) = slot.as_ref() {
        if current.owner != owner {
            return if on {
                Err("Outra janela está usando os atalhos.".into())
            } else {
                Ok(())
            };
        }
    }
    if let Some(old) = slot.take() {
        let _ = old.stop.send(());
        let _ = old.handle.join();
    }
    if !on {
        return Ok(());
    }
    let app = app.clone();
    let window = owner.to_owned();
    let (stop, rx) = mpsc::channel();
    let (ready, registered) = mpsc::channel();
    let handle = thread::spawn(move || {
        let keys = [VK_LEFT, VK_SPACE, VK_RIGHT];
        let mut installed = 0;
        let hwnd = std::ptr::null_mut();
        for key in keys {
            if unsafe {
                RegisterHotKey(
                    hwnd,
                    installed + 1,
                    MOD_CONTROL | MOD_ALT | MOD_NOREPEAT,
                    key.into(),
                )
            } == 0
            {
                break;
            }
            installed += 1;
        }
        let _ = ready.send(installed == 3);
        if installed == 3 {
            let mut msg = MSG::default();
            while let Err(mpsc::RecvTimeoutError::Timeout) =
                rx.recv_timeout(std::time::Duration::from_millis(70))
            {
                while unsafe { PeekMessageW(&mut msg, hwnd, WM_HOTKEY, WM_HOTKEY, PM_REMOVE) } != 0
                {
                    let _ = app.emit_to(window.as_str(), "listen-key", msg.wParam);
                }
            }
        }
        for id in 1..=installed {
            unsafe {
                UnregisterHotKey(hwnd, id);
            }
        }
    });
    if registered.recv() != Ok(true) {
        let _ = handle.join();
        return Err("Um dos atalhos Ctrl + Alt já está em uso.".into());
    }
    *slot = Some(Binding {
        owner: owner.to_owned(),
        stop,
        handle,
    });
    Ok(())
}
