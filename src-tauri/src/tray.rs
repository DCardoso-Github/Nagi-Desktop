//! The icon must be reachable before the main window can be hidden.
use super::*;
use std::time::{Duration, Instant};
use tauri::{
    Emitter,
    menu::{Menu, MenuItem, PredefinedMenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
};

const ID: &str = "nagi-background";

pub fn restore(app: &tauri::AppHandle) -> Result<()> {
    let main = app
        .get_webview_window("main")
        .context("Janela principal indisponível.")?;
    main.show()?;
    main.unminimize()?;
    main.set_focus()?;
    let _ = main.emit_to("main", "nagi-background", false);
    if let Some(icon) = app.tray_by_id(ID) {
        icon.set_visible(false)?;
    }
    Ok(())
}

fn hide(app: &tauri::AppHandle) -> Result<()> {
    let main = app
        .get_webview_window("main")
        .context("Janela principal indisponível.")?;
    if let Some(tray) = app.tray_by_id(ID) {
        tray.set_visible(true)?;
    } else {
        let open = MenuItem::with_id(app, "nagi-open", "Abrir Nagi", true, None::<&str>)?;
        let quit = MenuItem::with_id(app, "nagi-quit", "Sair da Nagi", true, None::<&str>)?;
        let separator = PredefinedMenuItem::separator(app)?;
        let menu = Menu::with_items(app, &[&open, &separator, &quit])?;
        let icon = app
            .default_window_icon()
            .context("Ícone da Nagi indisponível.")?;
        TrayIconBuilder::with_id(ID)
            .icon(icon.clone())
            .tooltip("Nagi · Em segundo plano")
            .menu(&menu)
            .show_menu_on_left_click(false)
            .on_tray_icon_event(|tray, event| {
                if matches!(
                    event,
                    TrayIconEvent::Click {
                        button: MouseButton::Left,
                        button_state: MouseButtonState::Up,
                        ..
                    }
                ) {
                    let _ = restore(tray.app_handle());
                }
            })
            .on_menu_event(|app, event| match event.id().as_ref() {
                "nagi-open" => {
                    let _ = restore(app);
                }
                "nagi-quit" => {
                    let _ = restore(app);
                    let _ = app.emit_to("main", "nagi-tray-exit", ());
                }
                _ => {}
            })
            .build(app)?;
    }
    main.hide()?;
    let _ = main.emit_to("main", "nagi-background", true);
    Ok(())
}

pub fn handle(app: &tauri::AppHandle, p: &Value) -> Result<Value> {
    match required(p, "op")? {
        "hide" => hide(app)?,
        "exit" => {
            // Readers own their sessions. Allow their close handlers to flush first.
            for (label, win) in app.webview_windows() {
                if label != "main" {
                    win.close()?;
                }
            }
            let start = Instant::now();
            while app.webview_windows().keys().any(|label| label != "main") {
                ensure!(
                    start.elapsed() < Duration::from_secs(15),
                    "Há uma janela aberta. Confira se a leitura foi salva antes de sair."
                );
                std::thread::sleep(Duration::from_millis(80));
            }
            app.exit(0);
        }
        _ => bail!("Ação de janela desconhecida."),
    }
    Ok(Value::Null)
}
