use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::atomic::Ordering;
use tauri::{AppHandle, Emitter, State, WebviewWindow, Window};
use crate::AppState;
use oorty_services::{
    detect_model_signature, generate_sprite, AifAppendNoteRequest, AifDecryptedBlock,
    AifInspectResult, AifSearchMatch, AifStore, FileEntry, FileWatchEvent, GitFileStatus,
    Harness2Engine, HarnessExperienceRecord, NyxDiffusionFrame, NyxGenerateRequest,
    NyxModelSignature, OortyLANSyncStatus, ProbeReceipt, ProposalCandidate, RemoteGatewayConfig,
    RosetteChatRequest, RosetteGatewayClient, RosetteGatewayConfig, RosetteModelEntry,
    RosetteOrchestrateRequest, RosetteOrchestrateResult, RosetteReply, RuntimeBinaryStatus,
    RuntimeEngineKind, RuntimeInstallReceipt, TunnelStartRequest, TunnelStatus,
};
use crate::updater::{
    ReleaseUpdateConfig, TauriUpdateEmitter, UpdateCheckResultPayload, UpdateStatePayload,
};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WindowChromeState {
    pub is_maximized: bool,
    pub is_fullscreen: bool,
    pub is_focused: bool,
    #[serde(rename = "macOSMajorVersion", skip_serializing_if = "Option::is_none")]
    pub mac_os_major_version: Option<u32>,
    pub supports_native_rounded_corners: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DesktopZoomState {
    pub zoom_level: i32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WindowControlsOverlayMetrics {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub left_padding_px: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub right_padding_px: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub title_bar_height_px: Option<u32>,
}

const DESKTOP_ZOOM_MIN_LEVEL: i32 = -3;
const DESKTOP_ZOOM_MAX_LEVEL: i32 = 5;
const DESKTOP_ZOOM_FACTOR_STEP: f64 = 1.1;
const DEFAULT_WINDOW_WIDTH: f64 = 1280.0;
const DEFAULT_WINDOW_HEIGHT: f64 = 850.0;

pub fn clamp_desktop_zoom_level(level: i32) -> i32 {
    level.clamp(DESKTOP_ZOOM_MIN_LEVEL, DESKTOP_ZOOM_MAX_LEVEL)
}

pub fn resolve_desktop_zoom_factor(level: i32) -> f64 {
    DESKTOP_ZOOM_FACTOR_STEP.powi(clamp_desktop_zoom_level(level))
}

fn resolve_macos_major_version() -> Option<u32> {
    if !cfg!(target_os = "macos") {
        return None;
    }
    let output = Command::new("uname").arg("-r").output().ok()?;
    let release = String::from_utf8_lossy(&output.stdout);
    let major = release.split('.').next()?.trim().parse::<u32>().ok()?;
    Some(if major >= 25 { major + 1 } else { major.saturating_sub(9) })
}

fn resolve_windows_build_number() -> Option<u32> {
    if !cfg!(target_os = "windows") {
        return None;
    }
    let output = Command::new("cmd").args(["/C", "ver"]).output().ok()?;
    let text = String::from_utf8_lossy(&output.stdout);
    text.split(|ch: char| !ch.is_ascii_digit() && ch != '.')
        .filter(|part| part.contains('.'))
        .find_map(|part| part.split('.').nth(2).and_then(|build| build.parse::<u32>().ok()))
}

fn resolve_native_rounded_corners() -> bool {
    resolve_windows_build_number().map(|build| build >= 22000).unwrap_or(false)
}

#[derive(Debug, Clone, Copy)]
struct DesktopWindowChromeBase {
    mac_os_major_version: Option<u32>,
    supports_native_rounded_corners: bool,
}

static WINDOW_CHROME_BASE: std::sync::OnceLock<DesktopWindowChromeBase> = std::sync::OnceLock::new();

fn resolve_window_chrome_base() -> DesktopWindowChromeBase {
    *WINDOW_CHROME_BASE.get_or_init(|| DesktopWindowChromeBase {
        mac_os_major_version: resolve_macos_major_version(),
        supports_native_rounded_corners: resolve_native_rounded_corners(),
    })
}

pub fn resolve_window_chrome_state(is_maximized: bool, is_fullscreen: bool, is_focused: bool) -> WindowChromeState {
    let base = resolve_window_chrome_base();
    WindowChromeState {
        is_maximized,
        is_fullscreen,
        is_focused,
        mac_os_major_version: base.mac_os_major_version,
        supports_native_rounded_corners: base.supports_native_rounded_corners,
    }
}

pub fn resolve_overlay_metrics(zoom_level: i32) -> WindowControlsOverlayMetrics {
    let factor = resolve_desktop_zoom_factor(zoom_level);
    if cfg!(target_os = "macos") {
        WindowControlsOverlayMetrics {
            left_padding_px: Some((96.0 / factor).round() as u32),
            right_padding_px: None,
            title_bar_height_px: None,
        }
    } else if cfg!(target_os = "windows") {
        WindowControlsOverlayMetrics {
            left_padding_px: None,
            right_padding_px: Some((136.0 / factor).round() as u32),
            title_bar_height_px: Some((48.0 * factor).round() as u32),
        }
    } else {
        WindowControlsOverlayMetrics {
            left_padding_px: None,
            right_padding_px: None,
            title_bar_height_px: None,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EditorInfo {
    pub id: String,
    pub name: String,
    pub icon_data_url: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveFileRequest {
    pub suggested_name: String,
    pub data: Option<Vec<u8>>,
    pub source_url: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveFileResult {
    pub success: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub path: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub canceled: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TerminalInfoDto {
    pub id: String,
    pub shell: String,
    pub font_family: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub font_size: Option<u32>,
    pub font_family_source: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FileStatDto {
    pub path: String,
    pub r#type: String,
    pub size: u64,
    pub mtime_ms: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FileExistsDto {
    pub path: String,
    pub exists: bool,
}

// Window Controls & CSD
#[tauri::command]
pub fn window_minimize(window: Window) -> Result<(), String> {
    window.minimize().map_err(|e| e.to_string())
}

#[tauri::command]
pub fn window_maximize(window: Window) -> Result<(), String> {
    window.maximize().map_err(|e| e.to_string())
}

#[tauri::command]
pub fn window_toggle_maximize(window: Window) -> Result<(), String> {
    let is_max = window.is_maximized().map_err(|e| e.to_string())?;
    if is_max {
        window.unmaximize().map_err(|e| e.to_string())
    } else {
        window.maximize().map_err(|e| e.to_string())
    }
}

#[tauri::command]
pub fn window_close(window: Window) -> Result<(), String> {
    window.close().map_err(|e| e.to_string())
}

#[tauri::command]
pub fn window_is_maximized(window: Window) -> bool {
    window.is_maximized().unwrap_or(false)
}

#[tauri::command]
pub fn window_start_dragging(window: Window) -> Result<(), String> {
    window.start_dragging().map_err(|e| e.to_string())
}

#[tauri::command]
pub fn get_desktop_window_chrome_state(window: Window) -> WindowChromeState {
    resolve_window_chrome_state(
        window.is_maximized().unwrap_or(false),
        window.is_fullscreen().unwrap_or(false),
        window.is_focused().unwrap_or(true),
    )
}

#[tauri::command]
pub fn window_toggle_fullscreen(window: Window) -> Result<(), String> {
    let is_fullscreen = window.is_fullscreen().map_err(|e| e.to_string())?;
    window
        .set_fullscreen(!is_fullscreen)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn window_reset_size(window: Window) -> Result<(), String> {
    if window.is_fullscreen().unwrap_or(false) {
        window.set_fullscreen(false).map_err(|e| e.to_string())?;
    }
    if window.is_maximized().unwrap_or(false) {
        window.unmaximize().map_err(|e| e.to_string())?;
    }
    window
        .set_size(tauri::LogicalSize::new(
            DEFAULT_WINDOW_WIDTH,
            DEFAULT_WINDOW_HEIGHT,
        ))
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn get_desktop_zoom_level(state: State<AppState>) -> DesktopZoomState {
    DesktopZoomState {
        zoom_level: state.zoom_level.load(Ordering::Relaxed),
    }
}

#[tauri::command]
pub fn get_window_controls_overlay_metrics(
    state: State<AppState>,
) -> WindowControlsOverlayMetrics {
    resolve_overlay_metrics(state.zoom_level.load(Ordering::Relaxed))
}

fn apply_desktop_zoom_level(
    window: &WebviewWindow,
    state: &AppState,
    next_level: i32,
) -> Result<DesktopZoomState, String> {
    let level = clamp_desktop_zoom_level(next_level);
    state.zoom_level.store(level, Ordering::Relaxed);
    window
        .set_zoom(resolve_desktop_zoom_factor(level))
        .map_err(|e| e.to_string())?;

    let payload = DesktopZoomState { zoom_level: level };
    let _ = window.emit("oorty:desktop-zoom-level-changed", payload.clone());
    let _ = window.emit(
        "oorty:window-controls-overlay-changed",
        resolve_overlay_metrics(level),
    );
    let _ = state
        .database_service
        .set_setting("desktop_zoom_level", &level.to_string());

    Ok(payload)
}

#[tauri::command]
pub fn desktop_adjust_zoom(
    action: String,
    window: WebviewWindow,
    state: State<AppState>,
) -> Result<DesktopZoomState, String> {
    let current = state.zoom_level.load(Ordering::Relaxed);
    let next = match action.as_str() {
        "reset" => 0,
        "in" => current + 1,
        "out" => current - 1,
        other => return Err(format!("Unknown desktop zoom action: {}", other)),
    };
    apply_desktop_zoom_level(&window, &state, next)
}

// File & Shell Handlers
#[tauri::command]
pub fn open_in_file_manager(path: String) -> Result<(), String> {
    let p = Path::new(&path);
    if !p.exists() {
        return Err(format!("Path does not exist: {}", path));
    }

    #[cfg(target_os = "windows")]
    {
        if p.is_file() {
            Command::new("explorer")
                .arg(format!("/select,{}", path.replace('/', "\\")))
                .spawn()
                .map_err(|e| format!("Failed to open explorer: {}", e))?;
        } else {
            Command::new("explorer")
                .arg(path.replace('/', "\\"))
                .spawn()
                .map_err(|e| format!("Failed to open explorer: {}", e))?;
        }
        return Ok(());
    }

    #[cfg(target_os = "macos")]
    {
        Command::new("open")
            .arg("-R")
            .arg(&path)
            .spawn()
            .map_err(|e| format!("Failed to reveal in Finder: {}", e))?;
        return Ok(());
    }

    #[cfg(not(any(target_os = "windows", target_os = "macos")))]
    {
        if p.is_file() {
            if let Ok(canonical) = p.canonicalize() {
                let uri = format!("file://{}", canonical.to_string_lossy());
                let dbus_result = Command::new("dbus-send")
                    .args([
                        "--session",
                        "--dest=org.freedesktop.FileManager1",
                        "--type=method_call",
                        "/org/freedesktop/FileManager1",
                        "org.freedesktop.FileManager1.ShowItems",
                        &format!("array:string:\"{}\"", uri),
                        "string:\"\"",
                    ])
                    .output();

                if let Ok(output) = dbus_result {
                    if output.status.success() {
                        return Ok(());
                    }
                }
            }
        }

        let dir_to_open = if p.is_file() {
            p.parent().unwrap_or(p)
        } else {
            p
        };

        Command::new("xdg-open")
            .arg(dir_to_open)
            .spawn()
            .map_err(|e| format!("Failed to run xdg-open: {}", e))?;

        Ok(())
    }
}

#[tauri::command]
pub fn open_external_file(path: String) -> Result<(), String> {
    let p = Path::new(&path);
    if !p.exists() {
        return Err(format!("File does not exist: {}", path));
    }

    #[cfg(target_os = "windows")]
    {
        Command::new("explorer")
            .arg(path.replace('/', "\\"))
            .spawn()
            .map_err(|e| format!("Failed to open file: {}", e))?;
        return Ok(());
    }

    #[cfg(target_os = "macos")]
    {
        Command::new("open")
            .arg(&path)
            .spawn()
            .map_err(|e| format!("Failed to open file: {}", e))?;
        return Ok(());
    }

    #[cfg(not(any(target_os = "windows", target_os = "macos")))]
    {
        Command::new("xdg-open")
            .arg(&path)
            .spawn()
            .map_err(|e| format!("Failed to open file: {}", e))?;
        Ok(())
    }
}

fn encode_remote_path(path: &str) -> String {
    format!(
        "/{}",
        percent_encode(path.trim_start_matches('/'), true)
    )
}

fn percent_encode(value: &str, keep_slash: bool) -> String {
    let mut encoded = String::with_capacity(value.len());
    for byte in value.bytes() {
        let is_unreserved = byte.is_ascii_alphanumeric()
            || matches!(byte, b'-' | b'_' | b'.' | b'~')
            || (keep_slash && byte == b'/');
        if is_unreserved {
            encoded.push(byte as char);
        } else {
            encoded.push_str(&format!("%{:02X}", byte));
        }
    }
    encoded
}

fn default_wsl_distro() -> Option<String> {
    let output = Command::new("wsl.exe").args(["-l", "-q"]).output().ok()?;
    if !output.status.success() {
        return None;
    }
    String::from_utf8_lossy(&output.stdout)
        .lines()
        .map(|line| line.trim().trim_start_matches('\u{feff}'))
        .find(|line| !line.is_empty())
        .map(str::to_string)
}

fn launch_vscode_remote(bin: &str, uri: &str, path_kind: Option<&str>) -> Result<(), String> {
    let argument = if path_kind == Some("file") {
        "--file-uri"
    } else {
        "--folder-uri"
    };
    Command::new(bin)
        .arg(argument)
        .arg(uri)
        .spawn()
        .map(|_| ())
        .map_err(|e| format!("Failed to launch VS Code remote workspace: {}", e))
}

fn open_wsl_path_in_explorer(
    path: &str,
    distro: &str,
    path_kind: Option<&str>,
) -> Result<(), String> {
    let suffix = path
        .split('/')
        .filter(|segment| !segment.is_empty())
        .collect::<Vec<_>>()
        .join("\\");
    let suffix = if suffix.is_empty() {
        String::new()
    } else {
        format!("\\{}", suffix)
    };
    let mut last_error = String::new();
    for candidate in [
        format!("\\\\wsl.localhost\\{}{}", distro, suffix),
        format!("\\\\wsl$\\{}{}", distro, suffix),
    ] {
        let mut command = Command::new("explorer.exe");
        if path_kind == Some("file") {
            command.arg(format!("/select,{}", candidate));
        } else {
            command.arg(&candidate);
        }
        match command.spawn() {
            Ok(_) => return Ok(()),
            Err(error) => last_error = error.to_string(),
        }
    }
    Err(last_error)
}

#[tauri::command]
pub fn open_in_editor(
    editor_id: String,
    path: String,
    line: Option<u32>,
    col: Option<u32>,
    remote_target: Option<serde_json::Value>,
    path_kind: Option<String>,
) -> Result<(), String> {
    let id = editor_id.to_lowercase();
    let is_vscode = matches!(
        id.as_str(),
        "vscode" | "code" | "vscode-insiders" | "code-insiders"
    );
    let remote_kind = remote_target
        .as_ref()
        .and_then(|target| target.get("kind"))
        .and_then(|kind| kind.as_str());
    let resolved_path_kind = path_kind
        .as_deref()
        .or_else(|| {
            if Path::new(&path).is_file() {
                Some("file")
            } else if Path::new(&path).is_dir() {
                Some("directory")
            } else {
                None
            }
        });

    if let Some(target) = remote_target.as_ref() {
        if remote_kind == Some("ssh") && is_vscode {
            let authority = target
                .get("sshConfigAlias")
                .and_then(|value| value.as_str())
                .map(str::trim)
                .filter(|alias| !alias.is_empty())
                .map(str::to_string)
                .unwrap_or_else(|| {
                    let username = target
                        .get("username")
                        .and_then(|value| value.as_str())
                        .unwrap_or("")
                        .trim();
                    let host = target
                        .get("host")
                        .and_then(|value| value.as_str())
                        .unwrap_or("")
                        .trim();
                    let user_host = if username.is_empty() {
                        host.to_string()
                    } else {
                        format!("{}@{}", username, host)
                    };
                    match target.get("port").and_then(|value| value.as_u64()) {
                        Some(port) if port != 22 => format!("{}:{}", user_host, port),
                        _ => user_host,
                    }
                });
            let uri = format!(
                "vscode-remote://ssh-remote+{}{}",
                percent_encode(&authority, false),
                encode_remote_path(&path)
            );
            let bin = if id.contains("insiders") {
                "code-insiders"
            } else {
                "code"
            };
            return launch_vscode_remote(bin, &uri, resolved_path_kind);
        }

        if remote_kind == Some("wsl") {
            let distro = target
                .get("distro")
                .and_then(|value| value.as_str())
                .map(str::trim)
                .filter(|distro| !distro.is_empty())
                .map(str::to_string)
                .or_else(default_wsl_distro);
            let Some(distro) = distro else {
                return Err("Missing WSL distro for editor open".to_string());
            };
            if is_vscode {
                let uri = format!(
                    "vscode-remote://wsl+{}{}",
                    percent_encode(&distro, false),
                    encode_remote_path(&path)
                );
                let bin = if id.contains("insiders") {
                    "code-insiders"
                } else {
                    "code"
                };
                return launch_vscode_remote(bin, &uri, resolved_path_kind);
            }
            if id == "explorer" {
                return open_wsl_path_in_explorer(&path, &distro, resolved_path_kind);
            }
        }
    }

    if id == "finder" || id == "explorer" {
        return if Path::new(&path).is_file() {
            open_in_file_manager(path)
        } else {
            open_external_file(path)
        };
    }

    let bin = match id.as_str() {
        "vscode" | "code" => "code",
        "vscode-insiders" => "code-insiders",
        "cursor" => "cursor",
        "zed" => "zed",
        "sublime" | "subl" => "subl",
        "neovim" | "nvim" => "nvim",
        "gedit" => "gedit",
        "kate" => "kate",
        "notepad++" | "notepadplusplus" => "notepad++",
        "idea" => "idea",
        "webstorm" => "webstorm",
        "pycharm" => "pycharm",
        "goland" => "goland",
        _ => editor_id.as_str(),
    };

    let mut cmd = Command::new(bin);

    match bin {
        "code" | "code-insiders" | "cursor" => {
            if let Some(l) = line {
                let target = if let Some(c) = col {
                    format!("{}:{}:{}", path, l, c)
                } else {
                    format!("{}:{}", path, l)
                };
                cmd.arg("-g").arg(target);
            } else {
                cmd.arg(&path);
            }
        }
        "zed" | "subl" => {
            if let Some(l) = line {
                let target = if let Some(c) = col {
                    format!("{}:{}:{}", path, l, c)
                } else {
                    format!("{}:{}", path, l)
                };
                cmd.arg(target);
            } else {
                cmd.arg(&path);
            }
        }
        "kate" => {
            if let Some(l) = line {
                cmd.arg("--line").arg(l.to_string());
            }
            if let Some(c) = col {
                cmd.arg("--column").arg(c.to_string());
            }
            cmd.arg(&path);
        }
        "gedit" => {
            if let Some(l) = line {
                if let Some(c) = col {
                    cmd.arg(format!("+{}:{}", l, c));
                } else {
                    cmd.arg(format!("+{}", l));
                }
            }
            cmd.arg(&path);
        }
        "nvim" => {
            if let Some(l) = line {
                cmd.arg(format!("+{}", l));
            }
            cmd.arg(&path);
        }
        "notepad++" => {
            if let Some(l) = line {
                cmd.arg(format!("-n{}", l));
            }
            if let Some(c) = col {
                cmd.arg(format!("-c{}", c));
            }
            cmd.arg(&path);
        }
        _ => {
            if bin == "idea" || bin == "webstorm" || bin == "pycharm" || bin == "goland" {
                if let Some(l) = line {
                    cmd.arg("--line").arg(l.to_string());
                }
                if let Some(c) = col {
                    cmd.arg("--column").arg(c.to_string());
                }
            }
            cmd.arg(&path);
        }
    }

    cmd.spawn()
        .map_err(|e| format!("Failed to launch editor '{}' (binary '{}'): {}", editor_id, bin, e))?;

    Ok(())
}

fn is_binary_in_path(cmd: &str) -> bool {
    if let Ok(path_var) = std::env::var("PATH") {
        let separator = if cfg!(windows) { ';' } else { ':' };
        for dir in path_var.split(separator) {
            let p = Path::new(dir).join(cmd);
            if p.is_file() {
                return true;
            }
            #[cfg(windows)]
            {
                if p.with_extension("exe").is_file() || p.with_extension("cmd").is_file() {
                    return true;
                }
            }
        }
    }
    false
}

#[tauri::command]
pub fn get_installed_editors() -> Vec<EditorInfo> {
    let mut editors = Vec::new();

    let has_vscode = is_binary_in_path("code")
        || Path::new("/usr/bin/code").exists()
        || Path::new("/usr/local/bin/code").exists()
        || Path::new("/var/lib/flatpak/exports/bin/com.visualstudio.code").exists()
        || (cfg!(windows) && Path::new("C:\\Program Files\\Microsoft VS Code\\Code.exe").exists());
    if has_vscode {
        editors.push(EditorInfo {
            id: "vscode".to_string(),
            name: "VS Code".to_string(),
            icon_data_url: "data:image/svg+xml;utf8,<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 24 24\" fill=\"%23007ACC\"><path d=\"M23.15 2.587L18.21.21a1.494 1.494 0 0 0-1.705.29l-9.46 8.63-4.12-3.128a.999.999 0 0 0-1.276.057L.327 7.261A1 1 0 0 0 .326 8.74L3.899 12 .326 15.26a1 1 0 0 0 .001 1.479L1.65 17.94a.999.999 0 0 0 1.276.057l4.12-3.128 9.46 8.63a1.492 1.492 0 0 0 1.704.29l4.942-2.377A1.5 1.5 0 0 0 24 20.06V3.939a1.5 1.5 0 0 0-.85-1.352zM18.5 16.5l-8-4.5 8-4.5v9z\"/></svg>".to_string(),
        });
    }

    let has_vscode_insiders = is_binary_in_path("code-insiders")
        || Path::new("/usr/bin/code-insiders").exists()
        || Path::new("/usr/local/bin/code-insiders").exists()
        || Path::new("/Applications/Visual Studio Code - Insiders.app").exists()
        || (cfg!(windows)
            && Path::new("C:\\Program Files\\Microsoft VS Code Insiders\\Code - Insiders.exe").exists());
    if has_vscode_insiders {
        editors.push(EditorInfo {
            id: "vscode-insiders".to_string(),
            name: "VS Code Insiders".to_string(),
            icon_data_url: "data:image/svg+xml;utf8,<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 24 24\" fill=\"%23007ACC\"><path d=\"M23.15 2.587L18.21.21a1.494 1.494 0 0 0-1.705.29l-9.46 8.63-4.12-3.128a.999.999 0 0 0-1.276.057L.327 7.261A1 1 0 0 0 .326 8.74L3.899 12 .326 15.26a1 1 0 0 0 .001 1.479L1.65 17.94a.999.999 0 0 0 1.276.057l4.12-3.128 9.46 8.63a1.492 1.492 0 0 0 1.704.29l4.942-2.377A1.5 1.5 0 0 0 24 20.06V3.939a1.5 1.5 0 0 0-.85-1.352zM18.5 16.5l-8-4.5 8-4.5v9z\"/></svg>".to_string(),
        });
    }

    let has_trae = is_binary_in_path("trae")
        || Path::new("/Applications/Trae.app").exists()
        || Path::new("/Applications/Trae CN.app").exists();
    if has_trae {
        editors.push(EditorInfo {
            id: "trae".to_string(),
            name: "Trae".to_string(),
            icon_data_url: "data:image/svg+xml;utf8,<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 24 24\" fill=\"%23FF4D4F\"><circle cx=\"12\" cy=\"12\" r=\"9\"/></svg>".to_string(),
        });
    }

    for (id, name, binary, mac_app) in [
        ("idea", "IntelliJ IDEA", "idea", "/Applications/IntelliJ IDEA.app"),
        ("webstorm", "WebStorm", "webstorm", "/Applications/WebStorm.app"),
        ("pycharm", "PyCharm", "pycharm", "/Applications/PyCharm.app"),
        ("goland", "GoLand", "goland", "/Applications/GoLand.app"),
        ("clion", "CLion", "clion", "/Applications/CLion.app"),
    ] {
        if is_binary_in_path(binary) || Path::new(mac_app).exists() {
            editors.push(EditorInfo {
                id: id.to_string(),
                name: name.to_string(),
                icon_data_url: "data:image/svg+xml;utf8,<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 24 24\" fill=\"%23000000\"><rect x=\"3\" y=\"3\" width=\"18\" height=\"18\" rx=\"3\"/></svg>".to_string(),
            });
        }
    }

    let has_cursor = is_binary_in_path("cursor")
        || Path::new("/usr/bin/cursor").exists()
        || (cfg!(windows) && Path::new("C:\\Program Files\\Cursor\\Cursor.exe").exists());
    if has_cursor {
        editors.push(EditorInfo {
            id: "cursor".to_string(),
            name: "Cursor".to_string(),
            icon_data_url: "data:image/svg+xml;utf8,<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 24 24\" fill=\"currentColor\"><path d=\"M12 2L2 19.5h8.5l1.5 3.5 1.5-3.5H22L12 2zm0 4.5l5.5 10.5H6.5L12 6.5z\"/></svg>".to_string(),
        });
    }

    let has_zed = is_binary_in_path("zed") || Path::new("/usr/bin/zed").exists();
    if has_zed {
        editors.push(EditorInfo {
            id: "zed".to_string(),
            name: "Zed".to_string(),
            icon_data_url: "data:image/svg+xml;utf8,<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 24 24\" fill=\"%23008080\"><path d=\"M4 4h16v3.5L8.5 16.5H20V20H4v-3.5L15.5 7.5H4V4z\"/></svg>".to_string(),
        });
    }

    let has_subl = is_binary_in_path("subl")
        || is_binary_in_path("sublime_text")
        || Path::new("/usr/bin/subl").exists();
    if has_subl {
        editors.push(EditorInfo {
            id: "sublime".to_string(),
            name: "Sublime Text".to_string(),
            icon_data_url: "data:image/svg+xml;utf8,<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 24 24\" fill=\"%23FF9800\"><path d=\"M3 4l9-3 9 3-9 3-9-3zm0 6l9-3 9 3-9 3-9-3zm0 6l9-3 9 3-9 3-9-3zm0 6l9-3 9 3-9 3-9-3z\"/></svg>".to_string(),
        });
    }

    let has_nvim = is_binary_in_path("nvim") || Path::new("/usr/bin/nvim").exists();
    if has_nvim {
        editors.push(EditorInfo {
            id: "nvim".to_string(),
            name: "NeoVim".to_string(),
            icon_data_url: "data:image/svg+xml;utf8,<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 24 24\" fill=\"%2357A143\"><path d=\"M2.5 3v18l5.8-3.4V7.5L15.7 21h5.8V3l-5.8 3.4v10.1L8.3 3H2.5z\"/></svg>".to_string(),
        });
    }

    let has_gedit = is_binary_in_path("gedit") || Path::new("/usr/bin/gedit").exists();
    if has_gedit {
        editors.push(EditorInfo {
            id: "gedit".to_string(),
            name: "Gedit".to_string(),
            icon_data_url: "data:image/svg+xml;utf8,<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 24 24\" fill=\"%234A90E2\"><path d=\"M3 3h18v18H3V3zm4 4v2h10V7H7zm0 4v2h10v-2H7zm0 4v2h7v-2H7z\"/></svg>".to_string(),
        });
    }

    let has_kate = is_binary_in_path("kate") || Path::new("/usr/bin/kate").exists();
    if has_kate {
        editors.push(EditorInfo {
            id: "kate".to_string(),
            name: "Kate".to_string(),
            icon_data_url: "data:image/svg+xml;utf8,<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 24 24\" fill=\"%232B78C5\"><path d=\"M4 2v20h4V13.5l6 8.5h5l-7.5-10.5L20 2h-5l-7 8V2H4z\"/></svg>".to_string(),
        });
    }

    let has_notepadpp = is_binary_in_path("notepad++")
        || (cfg!(windows) && (
            Path::new("C:\\Program Files\\Notepad++\\notepad++.exe").exists()
            || Path::new("C:\\Program Files (x86)\\Notepad++\\notepad++.exe").exists()
        ));
    if has_notepadpp {
        editors.push(EditorInfo {
            id: "notepad++".to_string(),
            name: "Notepad++".to_string(),
            icon_data_url: "data:image/svg+xml;utf8,<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 24 24\" fill=\"%2390BA3E\"><path d=\"M19 3H5c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h14c1.1 0 2-.9 2-2V5c0-1.1-.9-2-2-2zm-5 14H7v-2h7v2zm3-4H7v-2h10v2zm0-4H7V7h10v2z\"/></svg>".to_string(),
        });
    }

    editors
}

#[tauri::command]
pub async fn save_file(
    app: AppHandle,
    payload: SaveFileRequest,
) -> Result<SaveFileResult, String> {
    use tauri_plugin_dialog::DialogExt;

    let suggested_name = payload.suggested_name.clone();
    let app_clone = app.clone();

    let selected_path = tokio::task::spawn_blocking(move || {
        app_clone
            .dialog()
            .file()
            .set_file_name(&suggested_name)
            .blocking_save_file()
    })
    .await
    .map_err(|e| e.to_string())?;

    let path_str = match selected_path {
        Some(fp) => fp.to_string(),
        None => {
            return Ok(SaveFileResult {
                success: false,
                path: None,
                canceled: Some(true),
                error: None,
            });
        }
    };

    let bytes = if let Some(data) = payload.data {
        data
    } else if let Some(url) = payload.source_url {
        if url.starts_with("file://") {
            let local_path = url.trim_start_matches("file://");
            tokio::fs::read(local_path)
                .await
                .map_err(|e| format!("Failed to read source file: {}", e))?
        } else {
            return Err("Direct remote URL fetch not supported in save_file; provide binary data".to_string());
        }
    } else {
        return Err("Neither data nor sourceUrl was provided".to_string());
    };

    tokio::fs::write(&path_str, bytes)
        .await
        .map_err(|e| format!("Failed to write file to '{}': {}", path_str, e))?;

    Ok(SaveFileResult {
        success: true,
        path: Some(path_str),
        canceled: Some(false),
        error: None,
    })
}

// System Preferences & Diagnostics
#[tauri::command]
pub fn get_system_locale() -> String {
    #[cfg(target_os = "windows")]
    {
        if let Ok(lang) = std::env::var("LANG") {
            if !lang.trim().is_empty() {
                return normalize_locale(&lang);
            }
        }
        if let Ok(output) = Command::new("powershell")
            .args(["-NoProfile", "-Command", "[System.Globalization.CultureInfo]::CurrentCulture.Name"])
            .output()
        {
            let s = String::from_utf8_lossy(&output.stdout).trim().to_string();
            if !s.is_empty() {
                return s;
            }
        }
    }

    #[cfg(not(target_os = "windows"))]
    {
        for var in &["LC_ALL", "LC_MESSAGES", "LANG"] {
            if let Ok(val) = std::env::var(var) {
                let trimmed = val.trim();
                if !trimmed.is_empty() && trimmed != "C" && trimmed != "POSIX" {
                    return normalize_locale(trimmed);
                }
            }
        }
    }

    "en-US".to_string()
}

fn normalize_locale(raw: &str) -> String {
    let base = raw.split('.').next().unwrap_or(raw);
    let base = base.split('@').next().unwrap_or(base);
    base.replace('_', "-")
}

#[tauri::command]
pub fn set_application_locale(locale: String) -> Result<(), String> {
    if let Ok(mut config) = oorty_core::config::load_config() {
        config.locale = locale;
        let _ = oorty_core::config::save_config(&config);
    }
    Ok(())
}

#[tauri::command]
pub fn get_device_id() -> Result<String, String> {
    oorty_core::device::get_or_create_device_id().map_err(|e| e.to_string())
}

// Terminal Commands
#[allow(clippy::too_many_arguments)]
#[tauri::command]
pub async fn terminal_create(
    id: String,
    cols: u16,
    rows: u16,
    cwd: Option<String>,
    shell: Option<String>,
    on_data: tauri::ipc::Channel<String>,
    on_exit: tauri::ipc::Channel<i32>,
    state: State<'_, AppState>,
) -> Result<TerminalInfoDto, String> {
    let pty_manager = state.pty_manager.clone();
    let shell_choice = shell.clone().unwrap_or_else(|| {
        if cfg!(target_os = "windows") {
            std::env::var("COMSPEC").unwrap_or_else(|_| "powershell.exe".to_string())
        } else {
            std::env::var("SHELL").unwrap_or_else(|_| "/bin/bash".to_string())
        }
    });

    let (mut rx, mut exit_rx) = pty_manager
        .create_terminal(
            id.clone(),
            cols,
            rows,
            cwd.map(PathBuf::from),
            Some(shell_choice.clone()),
        )
        .map_err(|e| e.to_string())?;

    tokio::spawn(async move {
        while let Ok(bytes) = rx.recv().await {
            let s = String::from_utf8_lossy(&bytes).to_string();
            if on_data.send(s).is_err() {
                break;
            }
        }
    });

    tokio::spawn(async move {
        if let Ok(code) = exit_rx.recv().await {
            let _ = on_exit.send(code);
        }
    });

    Ok(TerminalInfoDto {
        id,
        shell: shell_choice,
        font_family: "monospace".to_string(),
        font_size: Some(14),
        font_family_source: "system".to_string(),
    })
}

#[tauri::command]
pub fn terminal_write(id: String, data: String, state: State<AppState>) -> Result<(), String> {
    state
        .pty_manager
        .write_terminal(&id, data.as_bytes())
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn terminal_resize(id: String, cols: u16, rows: u16, state: State<AppState>) -> Result<(), String> {
    state
        .pty_manager
        .resize_terminal(&id, cols, rows)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn terminal_dispose(id: String, state: State<AppState>) -> Result<(), String> {
    state
        .pty_manager
        .close_terminal(&id)
        .map_err(|e| e.to_string())
}

// File Commands
#[tauri::command]
pub async fn file_search_workspace(
    root_path: String,
    query: String,
    limit: Option<usize>,
    state: State<'_, AppState>,
) -> Result<Vec<FileEntry>, String> {
    let file_service = state.file_service.clone();
    tokio::task::spawn_blocking(move || {
        let root = Path::new(&root_path);
        if !root.exists() {
            return Ok(Vec::new());
        }
        let all_entries = file_service
            .walk_directory(root, Some(10))
            .map_err(|e| e.to_string())?;

        let q = query.to_lowercase();
        let max = limit.unwrap_or(100);

        let filtered: Vec<FileEntry> = all_entries
            .into_iter()
            .filter(|e| e.name.to_lowercase().contains(&q))
            .take(max)
            .collect();

        Ok(filtered)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn file_readdir(
    path: String,
    include_hidden: Option<bool>,
    _state: State<'_, AppState>,
) -> Result<Vec<FileEntry>, String> {
    tokio::task::spawn_blocking(move || {
        let p = Path::new(&path);
        if !p.exists() || !p.is_dir() {
            return Err(format!("Directory does not exist: {}", path));
        }
        let inc_hidden = include_hidden.unwrap_or(false);
        let mut entries = Vec::new();
        let read_dir = std::fs::read_dir(p).map_err(|e| e.to_string())?;
        for entry in read_dir.flatten() {
            let file_name = entry.file_name().to_string_lossy().to_string();
            if !inc_hidden && file_name.starts_with('.') {
                continue;
            }
            if let Ok(meta) = entry.metadata() {
                let modified_ms = meta
                    .modified()
                    .ok()
                    .and_then(|t| t.duration_since(std::time::SystemTime::UNIX_EPOCH).ok())
                    .map(|d| d.as_millis() as u64)
                    .unwrap_or(0);
                entries.push(FileEntry {
                    path: entry.path().to_string_lossy().to_string(),
                    name: file_name,
                    is_dir: meta.is_dir(),
                    size: meta.len(),
                    modified_ms,
                });
            }
        }
        entries.sort_by(|a, b| {
            if a.is_dir != b.is_dir {
                b.is_dir.cmp(&a.is_dir)
            } else {
                a.name.to_lowercase().cmp(&b.name.to_lowercase())
            }
        });
        Ok(entries)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn file_stat(path: String, _state: State<'_, AppState>) -> Result<FileStatDto, String> {
    tokio::task::spawn_blocking(move || {
        let p = Path::new(&path);
        let meta = std::fs::metadata(p).map_err(|e| e.to_string())?;
        let modified_ms = meta
            .modified()
            .ok()
            .and_then(|t| t.duration_since(std::time::SystemTime::UNIX_EPOCH).ok())
            .map(|d| d.as_millis() as u64)
            .unwrap_or(0);

        Ok(FileStatDto {
            path,
            r#type: if meta.is_dir() { "directory" } else { "file" }.to_string(),
            size: meta.len(),
            mtime_ms: modified_ms,
        })
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn file_read_text(
    path: String,
    offset: Option<usize>,
    length: Option<usize>,
    state: State<'_, AppState>,
) -> Result<String, String> {
    let file_service = state.file_service.clone();
    tokio::task::spawn_blocking(move || {
        file_service
            .read_text_file(Path::new(&path), offset, length)
            .map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn file_read_range(
    path: String,
    offset: u64,
    length: usize,
    state: State<'_, AppState>,
) -> Result<Vec<u8>, String> {
    let file_service = state.file_service.clone();
    tokio::task::spawn_blocking(move || {
        file_service
            .read_binary_range(Path::new(&path), offset, length)
            .map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn file_write_text(path: String, content: String, state: State<'_, AppState>) -> Result<(), String> {
    let file_service = state.file_service.clone();
    tokio::task::spawn_blocking(move || {
        file_service
            .write_file(Path::new(&path), &content)
            .map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub fn file_ensure_dir(path: String, state: State<AppState>) -> Result<(), String> {
    state
        .file_service
        .ensure_dir(Path::new(&path))
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn file_check_exists(paths: Vec<String>, state: State<AppState>) -> Result<Vec<FileExistsDto>, String> {
    let res = state
        .file_service
        .check_files_exist(&paths)
        .map_err(|e| e.to_string())?;
    Ok(res
        .into_iter()
        .map(|(path, exists)| FileExistsDto { path, exists })
        .collect())
}

#[tauri::command]
pub fn file_resolve_path(path: String) -> Result<String, String> {
    let p = if path.starts_with('~') {
        if let Some(home) = oorty_core::get_home_dir() {
            home.join(path.trim_start_matches("~/").trim_start_matches('~'))
        } else {
            PathBuf::from(&path)
        }
    } else {
        PathBuf::from(&path)
    };
    if let Ok(canon) = p.canonicalize() {
        Ok(canon.to_string_lossy().to_string())
    } else {
        Ok(p.to_string_lossy().to_string())
    }
}

// Git Commands
#[tauri::command]
pub async fn git_get_status(repo_path: String, state: State<'_, AppState>) -> Result<Vec<GitFileStatus>, String> {
    let git_service = state.git_service.clone();
    tokio::task::spawn_blocking(move || {
        git_service
            .status(Path::new(&repo_path))
            .map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn git_get_diff(repo_path: String, state: State<'_, AppState>) -> Result<String, String> {
    let git_service = state.git_service.clone();
    tokio::task::spawn_blocking(move || {
        git_service
            .diff(Path::new(&repo_path))
            .map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn git_get_branches(repo_path: String, state: State<'_, AppState>) -> Result<Vec<String>, String> {
    let git_service = state.git_service.clone();
    tokio::task::spawn_blocking(move || {
        git_service
            .branches(Path::new(&repo_path))
            .map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

// Storage Commands
#[tauri::command]
pub fn storage_get_setting(key: String, state: State<AppState>) -> Result<Option<String>, String> {
    state
        .database_service
        .get_setting(&key)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn storage_set_setting(key: String, value: String, state: State<AppState>) -> Result<(), String> {
    state
        .database_service
        .set_setting(&key, &value)
        .map_err(|e| e.to_string())
}

// File Watcher Commands
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct FileWatchPayload {
    id: String,
    #[serde(flatten)]
    event: FileWatchEvent,
}

#[tauri::command]
// 同步 Tauri command 由 GTK 主线程直接执行，不在 Tokio runtime 上下文中，
// 因此这里的 tokio::spawn 会触发 "there is no reactor running" panic（release 下 panic=abort）。
// 改为 async command 后由 Tauri 的 Tokio runtime 驱动，spawn 才能正常工作。
pub async fn file_watch(
    app: AppHandle,
    path: String,
    recursive: Option<bool>,
    state: State<'_, AppState>,
) -> Result<String, String> {
    let id = uuid::Uuid::new_v4().to_string();
    let (tx, mut rx) = tokio::sync::mpsc::channel::<FileWatchEvent>(256);
    let app_clone = app.clone();
    let emit_id = id.clone();

    // Spawn a throttled delivery loop (32ms batching frame) to protect WebView bridge from event storms
    tokio::spawn(async move {
        let mut interval = tokio::time::interval(tokio::time::Duration::from_millis(32));
        let mut pending: Option<FileWatchEvent> = None;
        loop {
            tokio::select! {
                maybe_evt = rx.recv() => {
                    match maybe_evt {
                        Some(evt) => {
                            pending = Some(evt);
                        }
                        None => break, // Channel closed
                    }
                }
                _ = interval.tick() => {
                    if let Some(event) = pending.take() {
                        let _ = app_clone.emit(
                            "oorty:file-watch",
                            FileWatchPayload {
                                id: emit_id.clone(),
                                event,
                            },
                        );
                    }
                }
            }
        }
    });

    state
        .file_watcher
        .watch(&id, Path::new(&path), recursive.unwrap_or(false), move |event| {
            let _ = tx.try_send(event);
        })
        .map_err(|e| e.to_string())?;

    Ok(id)
}

#[tauri::command]
pub fn file_unwatch(id: String, state: State<AppState>) -> Result<(), String> {
    state.file_watcher.unwatch(&id).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn file_dispose_all(state: State<AppState>) {
    state.file_watcher.dispose_all();
}

// RPC Channel Plumbing
#[tauri::command]
pub fn rpc_init_channel(_channel: tauri::ipc::Channel<Vec<u8>>) -> Result<(), String> {
    Ok(())
}

#[tauri::command]
pub fn rpc_send_message(_message: Vec<u8>) -> Result<(), String> {
    Ok(())
}

#[tauri::command]
pub async fn sidecar_ensure_ready(
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<crate::sidecar::SidecarReadyInfo, String> {
    let ready = state.sidecar.ensure_ready(&state.http_client).await?;
    let _ = app.emit("oorty:sidecar-ready", ready.clone());
    Ok(ready)
}

#[tauri::command]
pub async fn get_sidecar_url(
    state: State<'_, AppState>,
) -> Result<crate::sidecar::SidecarInfo, String> {
    state.sidecar.ensure_started(&state.http_client).await
}

// MCP User Directory
#[tauri::command]
pub async fn mcp_load_from_user_directory(
    request: crate::mcp::LoadMcpRequest,
) -> Result<crate::mcp::LoadMcpResult, String> {
    tokio::task::spawn_blocking(move || crate::mcp::load_from_user_directory(request))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn mcp_save_to_user_directory(
    request: crate::mcp::SaveMcpRequest,
) -> Result<(), String> {
    tokio::task::spawn_blocking(move || crate::mcp::save_to_user_directory(request))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn mcp_migrate_legacy_common(
    request: crate::mcp::MigrateLegacyMcpRequest,
) -> Result<crate::mcp::MigrateLegacyMcpResult, String> {
    tokio::task::spawn_blocking(move || crate::mcp::migrate_legacy_common_mcp(request))
        .await
        .map_err(|e| e.to_string())?
}

// CLI Agents
#[tauri::command]
pub async fn cli_agents_list(
    state: State<'_, AppState>,
) -> Result<Vec<crate::cli_agents::CliAgentInfo>, String> {
    Ok(state.cli_agents.detect_installed_agents().await)
}

#[tauri::command]
pub fn cli_agent_start(
    agent_id: String,
    args: Option<Vec<String>>,
    state: State<AppState>,
) -> crate::cli_agents::CliAgentStartResult {
    state.cli_agents.start_background_agent(&agent_id, args)
}

#[tauri::command]
pub fn cli_agent_stop(
    agent_id: String,
    state: State<AppState>,
) -> crate::cli_agents::CliAgentStopResult {
    state.cli_agents.stop_background_agent(&agent_id)
}

#[tauri::command]
pub async fn cli_agent_models(
    state: State<'_, AppState>,
) -> Result<Vec<crate::cli_agents::CliAgentModelDefinition>, String> {
    Ok(state.cli_agents.get_models().await)
}

// AIF v4.1 Native Binary Memory Commands
#[tauri::command]
pub async fn aif_inspect(path: String) -> Result<AifInspectResult, String> {
    tokio::task::spawn_blocking(move || {
        AifStore::new()
            .inspect_header(Path::new(&path))
            .map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn aif_read_block(path: String, block_id: String) -> Result<AifDecryptedBlock, String> {
    tokio::task::spawn_blocking(move || {
        AifStore::new()
            .read_block(Path::new(&path), &block_id)
            .map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn aif_append_note(request: AifAppendNoteRequest) -> Result<AifInspectResult, String> {
    tokio::task::spawn_blocking(move || {
        AifStore::new()
            .append_note(
                Path::new(&request.path),
                &request.summary,
                request.content.as_deref(),
                request.importance,
                request.tags,
                request.project_id.as_deref(),
                request.model_id.as_deref(),
            )
            .map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn aif_search(path: String, query: String) -> Result<Vec<AifSearchMatch>, String> {
    tokio::task::spawn_blocking(move || {
        AifStore::new()
            .search_blocks(Path::new(&path), &query)
            .map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

// Google Harness² Engine Commands
#[tauri::command]
pub async fn harness2_recall(
    workspace: String,
    query: String,
    top_k: Option<usize>,
) -> Result<Vec<HarnessExperienceRecord>, String> {
    tokio::task::spawn_blocking(move || {
        Harness2Engine::new()
            .recall_experiences(Path::new(&workspace), &query, top_k.unwrap_or(5))
            .map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn harness2_probe(
    workspace: String,
    candidate: ProposalCandidate,
    timeout_ms: Option<u64>,
) -> Result<Vec<ProbeReceipt>, String> {
    tokio::task::spawn_blocking(move || {
        Harness2Engine::new()
            .run_probe_sandbox(
                Path::new(&workspace),
                &candidate,
                timeout_ms.unwrap_or(15_000),
            )
            .map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn harness2_commit(
    workspace: String,
    record: HarnessExperienceRecord,
) -> Result<AifInspectResult, String> {
    tokio::task::spawn_blocking(move || {
        Harness2Engine::new()
            .commit_experience(Path::new(&workspace), &record)
            .map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

// Nyx-Image ONNX Diffusion Commands
#[tauri::command]
pub async fn nyx_detect_model(model_path: String) -> Result<NyxModelSignature, String> {
    tokio::task::spawn_blocking(move || {
        detect_model_signature(Path::new(&model_path)).map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn nyx_generate(
    request: NyxGenerateRequest,
    on_frame: tauri::ipc::Channel<NyxDiffusionFrame>,
) -> Result<NyxDiffusionFrame, String> {
    tokio::task::spawn_blocking(move || {
        generate_sprite(&request, |frame| {
            let _ = on_frame.send(frame);
        })
        .map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

// Sednium Rosette Gateway Commands
#[tauri::command]
pub async fn rosette_chat(
    config: RosetteGatewayConfig,
    request: RosetteChatRequest,
    state: State<'_, AppState>,
) -> Result<RosetteReply, String> {
    let client = RosetteGatewayClient::with_client(state.http_client.clone());
    client.chat(&config, &request).await
}

#[tauri::command]
pub async fn rosette_orchestrate(
    config: RosetteGatewayConfig,
    request: RosetteOrchestrateRequest,
    state: State<'_, AppState>,
) -> Result<RosetteOrchestrateResult, String> {
    let client = RosetteGatewayClient::with_client(state.http_client.clone());
    client.orchestrate(&config, &request).await
}

#[tauri::command]
pub async fn rosette_list_models(
    config: RosetteGatewayConfig,
    provider: Option<String>,
    state: State<'_, AppState>,
) -> Result<Vec<RosetteModelEntry>, String> {
    let client = RosetteGatewayClient::with_client(state.http_client.clone());
    client.list_models(&config, provider.as_deref()).await
}

// App Auto-Updater Commands
#[tauri::command]
pub fn updater_get_config(state: State<AppState>) -> ReleaseUpdateConfig {
    state.updater.get_config()
}

#[tauri::command]
pub fn updater_set_config(
    config: ReleaseUpdateConfig,
    state: State<AppState>,
) -> Result<ReleaseUpdateConfig, String> {
    state.updater.set_config(config)
}

#[tauri::command]
pub fn updater_get_state(state: State<AppState>) -> UpdateStatePayload {
    state.updater.get_state()
}

#[tauri::command]
pub async fn updater_check(
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<UpdateCheckResultPayload, String> {
    let emitter = TauriUpdateEmitter::new(app);
    state.updater.check(&state.http_client, &emitter, false).await
}

#[tauri::command]
pub async fn updater_download(
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<String, String> {
    let emitter = TauriUpdateEmitter::new(app);
    state.updater.download(&state.http_client, &emitter).await
}

#[tauri::command]
pub fn updater_cancel_download(app: AppHandle, state: State<AppState>) -> Result<(), String> {
    let emitter = TauriUpdateEmitter::new(app);
    state.updater.cancel_download(&emitter);
    Ok(())
}

#[tauri::command]
pub fn updater_skip_version(
    version: String,
    app: AppHandle,
    state: State<AppState>,
) -> Result<(), String> {
    let emitter = TauriUpdateEmitter::new(app);
    state.updater.skip_version(&version, &emitter)
}

#[tauri::command]
pub fn updater_install(app: AppHandle, state: State<AppState>) -> Result<(), String> {
    let emitter = TauriUpdateEmitter::new(app.clone());
    state.updater.install(Some(&app), &emitter)
}

#[tauri::command]
pub fn updater_acknowledge_release_notes(
    version: String,
    state: State<AppState>,
) -> Result<(), String> {
    state.updater.acknowledge_release_notes(&version)
}

// Dynamic Runtime Binary Upgrader Commands
#[tauri::command]
pub fn runtime_list_status(state: State<AppState>) -> Vec<RuntimeBinaryStatus> {
    state.runtime_manager.list_statuses()
}

#[tauri::command]
pub async fn runtime_install(
    engine: RuntimeEngineKind,
    version: Option<String>,
    state: State<'_, AppState>,
) -> Result<RuntimeInstallReceipt, String> {
    state
        .runtime_manager
        .install(engine, version.as_deref())
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn runtime_rollback(
    engine: RuntimeEngineKind,
    state: State<AppState>,
) -> Result<RuntimeBinaryStatus, String> {
    state
        .runtime_manager
        .rollback(engine)
        .map_err(|e| e.to_string())
}

// Self-Hosted Remote Gateway & Tunnel Supervisor Commands
#[tauri::command]
pub async fn remote_gateway_start(
    config: Option<RemoteGatewayConfig>,
    state: State<'_, AppState>,
) -> Result<OortyLANSyncStatus, String> {
    let mut cfg = config.unwrap_or_default();
    if cfg.upstream_ws_url.is_none() {
        cfg.upstream_ws_url = state.sidecar.ws_url_if_running();
    }
    if cfg
        .auth_token
        .as_deref()
        .map(str::trim)
        .unwrap_or("")
        .is_empty()
    {
        cfg.auth_token = Some(oorty_services::generate_random_token());
    }
    state
        .remote_gateway
        .start_gateway(cfg)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn remote_gateway_stop(state: State<AppState>) -> Result<OortyLANSyncStatus, String> {
    state.tunnel_supervisor.stop();
    state.remote_gateway.stop().map_err(|e| e.to_string())
}

#[tauri::command]
pub fn remote_gateway_status(state: State<AppState>) -> OortyLANSyncStatus {
    state.remote_gateway.get_status()
}

#[tauri::command]
pub async fn remote_tunnel_start(
    mut request: TunnelStartRequest,
    state: State<'_, AppState>,
) -> Result<TunnelStatus, String> {
    if request
        .gateway_auth_token
        .as_deref()
        .map(str::trim)
        .unwrap_or("")
        .is_empty()
    {
        request.gateway_auth_token = state.remote_gateway.get_status().auth_token;
    }
    state.tunnel_supervisor.start(request).await
}

#[tauri::command]
pub fn remote_tunnel_stop(state: State<AppState>) -> TunnelStatus {
    state.tunnel_supervisor.stop()
}
