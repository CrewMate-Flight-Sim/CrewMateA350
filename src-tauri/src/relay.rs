use std::{
    fs, io,
    path::{Path, PathBuf},
};

use tauri::{path::BaseDirectory, AppHandle, Manager};

const PACKAGE: &str = "crewmate-fms-relay";
const MANIFEST: &str = "manifest.json";

fn bundled_package(app_handle: &AppHandle) -> Result<PathBuf, String> {
    app_handle
        .path()
        .resolve(format!("Relay/{PACKAGE}"), BaseDirectory::Resource)
        .map_err(|e| e.to_string())
}

// Both the Store and the Steam version of MSFS 2024 can be installed
fn community_folders(app_handle: &AppHandle) -> Vec<PathBuf> {
    let path = app_handle.path();
    let store = path
        .local_data_dir()
        .map(|dir| dir.join("Packages/Microsoft.Limitless_8wekyb3d8bbwe/LocalCache/UserCfg.opt"));
    let steam = path
        .data_dir()
        .map(|dir| dir.join("Microsoft Flight Simulator 2024/UserCfg.opt"));

    [store, steam]
        .into_iter()
        .flatten()
        .filter_map(|config| fs::read(config).ok())
        .filter_map(|config| packages_path(&String::from_utf8_lossy(&config)))
        .map(|packages| packages.join("Community"))
        .filter(|community| community.is_dir())
        .collect()
}

fn packages_path(user_cfg: &str) -> Option<PathBuf> {
    user_cfg
        .lines()
        .find_map(|line| line.trim().strip_prefix("InstalledPackagesPath"))
        .map(|value| PathBuf::from(value.trim().trim_matches('"')))
}

fn package_version(package: &Path) -> Option<Vec<u32>> {
    let manifest = fs::read(package.join(MANIFEST)).ok()?;
    let manifest: serde_json::Value = serde_json::from_slice(&manifest).ok()?;
    manifest["package_version"]
        .as_str()?
        .split('.')
        .map(|part| part.parse().ok())
        .collect()
}

fn copy_dir(from: &Path, to: &Path) -> io::Result<()> {
    fs::create_dir_all(to)?;
    for entry in fs::read_dir(from)? {
        let entry = entry?;
        let target = to.join(entry.file_name());
        if entry.file_type()?.is_dir() {
            copy_dir(&entry.path(), &target)?;
        } else if entry.file_name() != MANIFEST {
            fs::copy(entry.path(), target)?;
        }
    }
    Ok(())
}

fn install_package(bundled: &Path, installed: &Path) -> io::Result<()> {
    if installed.exists() {
        fs::remove_dir_all(installed)?;
    }
    copy_dir(bundled, installed)?;
    // Last, so a copy that failed halfway still counts as not installed
    fs::copy(bundled.join(MANIFEST), installed.join(MANIFEST))?;
    Ok(())
}

#[tauri::command]
pub async fn get_relay_status(app_handle: AppHandle) -> Result<serde_json::Value, String> {
    let bundled = package_version(&bundled_package(&app_handle)?)
        .ok_or("the bundled FMS Relay is missing or damaged")?;
    let installed: Vec<_> = community_folders(&app_handle)
        .iter()
        .map(|community| package_version(&community.join(PACKAGE)))
        .collect();

    let status = if installed.is_empty() {
        "no-sim"
    } else if installed.iter().any(Option::is_none) {
        "missing"
    } else if installed.iter().flatten().any(|v| *v < bundled) {
        "outdated"
    } else {
        "installed"
    };
    let version = bundled.iter().map(u32::to_string).collect::<Vec<_>>();
    Ok(serde_json::json!({ "status": status, "bundledVersion": version.join(".") }))
}

#[tauri::command]
pub async fn install_relay(app_handle: AppHandle) -> Result<(), String> {
    let package = bundled_package(&app_handle)?;
    let bundled = package_version(&package).ok_or("the bundled FMS Relay is missing or damaged")?;

    for community in community_folders(&app_handle) {
        let installed = community.join(PACKAGE);
        // Another CrewMate app can have installed a newer one
        if package_version(&installed).is_some_and(|version| version >= bundled) {
            continue;
        }
        install_package(&package, &installed)
            .map_err(|e| format!("could not copy to {}: {e}", installed.display()))?;
    }
    Ok(())
}
