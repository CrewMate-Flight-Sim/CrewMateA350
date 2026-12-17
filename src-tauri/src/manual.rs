use tauri::{path::BaseDirectory, AppHandle, Manager};

const MANUAL_FILE: &str = "Manual/CrewmateA350-User-Manual.pdf";

#[tauri::command]
pub async fn open_manual(app_handle: AppHandle) -> Result<(), String> {
    let path = app_handle
        .path()
        .resolve(MANUAL_FILE, BaseDirectory::Resource)
        .map_err(|e| e.to_string())?;

    tauri_plugin_opener::open_path(path, None::<&str>).map_err(|e| e.to_string())
}
