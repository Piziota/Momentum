// The native shell around web/. Everything the browser build does in
// localStorage, this does in a real file, so the data survives clearing a
// browser's site data and sits where you can back it up.

use std::fs;
use std::io::Write;
use std::path::PathBuf;
use tauri::Manager;

#[cfg(desktop)]
use tauri::Emitter;

/// ~/Library/Application Support/Momentum/store.json on a Mac,
/// %APPDATA%\com.piyush.momentum\store.json on Windows (the bundle identifier).
fn store_file(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("No app data directory: {e}"))?;
    fs::create_dir_all(&dir).map_err(|e| format!("Could not create {dir:?}: {e}"))?;
    Ok(dir.join("store.json"))
}

#[tauri::command]
fn load_store(app: tauri::AppHandle) -> Result<Option<String>, String> {
    let path = store_file(&app)?;
    if !path.exists() {
        return Ok(None);
    }
    match fs::read_to_string(&path) {
        Ok(text) => Ok(Some(text)),
        Err(e) => Err(format!("Could not read {path:?}: {e}")),
    }
}

/// Write to a sibling file and rename it over the real one, so an interrupted
/// save cannot leave a half-written store behind.
#[tauri::command]
fn save_store(app: tauri::AppHandle, contents: String) -> Result<(), String> {
    let path = store_file(&app)?;
    let tmp = path.with_extension("json.tmp");
    {
        let mut f = fs::File::create(&tmp).map_err(|e| format!("Could not open {tmp:?}: {e}"))?;
        f.write_all(contents.as_bytes())
            .map_err(|e| format!("Could not write {tmp:?}: {e}"))?;
        f.sync_all().map_err(|e| format!("Could not flush {tmp:?}: {e}"))?;
    }
    fs::rename(&tmp, &path).map_err(|e| format!("Could not replace {path:?}: {e}"))
}

#[tauri::command]
fn store_location(app: tauri::AppHandle) -> Result<String, String> {
    Ok(store_file(&app)?.to_string_lossy().to_string())
}

/// If the store will not decode, the front end asks for it to be moved aside
/// rather than overwritten by an empty one.
#[tauri::command]
fn set_aside_store(app: tauri::AppHandle) -> Result<String, String> {
    let path = store_file(&app)?;
    let stamp = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0);
    let aside = path.with_file_name(format!("store.unreadable-{stamp}.json"));
    fs::rename(&path, &aside).map_err(|e| format!("Could not move {path:?}: {e}"))?;
    Ok(aside.to_string_lossy().to_string())
}

/// Used by import and export, with a path the person picked in a save or open
/// panel — never a path the page made up on its own.
#[tauri::command]
fn write_file(path: String, contents: String) -> Result<(), String> {
    fs::write(&path, contents).map_err(|e| format!("Could not write {path}: {e}"))
}

#[tauri::command]
fn read_file(path: String) -> Result<String, String> {
    fs::read_to_string(&path).map_err(|e| format!("Could not read {path}: {e}"))
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let mut builder = tauri::Builder::default().plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init());

    #[cfg(desktop)]
    {
        use tauri_plugin_global_shortcut::{
            Code, GlobalShortcutExt, Modifiers, Shortcut, ShortcutState,
        };

        // The same gesture as the Mac app: bring the window up and start typing.
        // Not Ctrl+Win+Space: Windows keeps that for switching input language.
        let capture = Shortcut::new(Some(Modifiers::CONTROL | Modifiers::SHIFT), Code::Space);
        builder = builder.plugin(
            tauri_plugin_global_shortcut::Builder::new()
                .with_handler(move |app, shortcut, event| {
                    if event.state() != ShortcutState::Pressed || shortcut != &capture {
                        return;
                    }
                    if let Some(w) = app.get_webview_window("main") {
                        let _ = w.show();
                        let _ = w.set_focus();
                        let _ = w.emit("momentum://quick-capture", ());
                    }
                })
                .build(),
        );

        // Registered here rather than on the plugin builder, where a shortcut that
        // another app already holds is a fatal error. Losing the global shortcut
        // should not stop Momentum from opening; Ctrl+K in the window still works.
        builder = builder.setup(move |app| {
            if let Err(e) = app.global_shortcut().register(capture) {
                eprintln!("Could not register the capture shortcut: {e}");
            }
            Ok(())
        });
    }

    builder
        .invoke_handler(tauri::generate_handler![
            load_store,
            save_store,
            store_location,
            set_aside_store,
            write_file,
            read_file
        ])
        .run(tauri::generate_context!())
        .expect("error while running Momentum");
}
