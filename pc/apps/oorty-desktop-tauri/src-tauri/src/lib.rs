use oorty_services::{
    DatabaseService, FileService, FileWatcherService, GgufSupervisor, GitService,
    OortyGGUFLaunchOptions, OortyGGUFStatus, OortyHardwareProfile, PtyManager, RemoteGateway,
    RuntimeManager, TunnelSupervisor,
};
use std::sync::atomic::AtomicI32;
use std::sync::{Arc, Mutex};
use std::time::Duration;
use tauri::{Emitter, Manager, State};

pub mod cli_agents;
pub mod commands;
pub mod mcp;
pub mod sidecar;
pub mod updater;
use cli_agents::CliAgentManager;
use commands::*;
use sidecar::SidecarManager;
use updater::{TauriUpdateEmitter, UpdaterManager};

pub struct AppState {
    pub file_service: Arc<FileService>,
    pub file_watcher: Arc<FileWatcherService>,
    pub pty_manager: Arc<PtyManager>,
    pub git_service: Arc<GitService>,
    pub gguf: Arc<GgufSupervisor>,
    pub runtime_manager: Arc<RuntimeManager>,
    pub remote_gateway: Arc<RemoteGateway>,
    pub tunnel_supervisor: Arc<TunnelSupervisor>,
    pub updater: Arc<UpdaterManager>,
    pub database_service: Arc<DatabaseService>,
    pub sidecar: Arc<SidecarManager>,
    pub cli_agents: Arc<CliAgentManager>,
    // 同步请求复用同一连接池；每次新建 Client 会丢失连接复用并重复建立 TLS。
    pub http_client: reqwest::Client,
    pub zoom_level: AtomicI32,
}

#[tauri::command]
fn gguf_get_status(state: State<AppState>) -> OortyGGUFStatus {
    state.gguf.get_status()
}

#[tauri::command]
fn gguf_get_hardware(state: State<AppState>) -> OortyHardwareProfile {
    state.gguf.get_hardware_profile()
}

#[tauri::command]
fn gguf_start(options: OortyGGUFLaunchOptions, state: State<AppState>) -> Result<OortyGGUFStatus, String> {
    state.gguf.start(options).map_err(|e| e.to_string())
}

#[tauri::command]
fn gguf_stop(state: State<AppState>) -> Result<OortyGGUFStatus, String> {
    state.gguf.stop().map_err(|e| e.to_string())
}

async fn sync_api(
    state: &AppState,
    method: reqwest::Method,
    path: &str,
    body: Option<serde_json::Value>,
) -> Result<serde_json::Value, String> {
    let info = state.sidecar.ensure_started(&state.http_client).await?;
    let mut request = state
        .http_client
        .request(method, format!("{}{}", info.http_url, path))
        .bearer_auth(&info.token);
    if let Some(body) = body {
        request = request.json(&body);
    }
    let response = request.send().await.map_err(|e| e.to_string())?;
    let status = response.status();
    let text = response.text().await.map_err(|e| e.to_string())?;
    if !status.is_success() {
        return Err(if text.trim().is_empty() {
            format!("Oorty sync request failed with {}", status)
        } else {
            text
        });
    }
    serde_json::from_str(&text).map_err(|e| e.to_string())
}

#[tauri::command]
async fn sync_get_status(state: State<'_, AppState>) -> Result<serde_json::Value, String> {
    sync_api(&state, reqwest::Method::GET, "/api/sync/status", None).await
}

#[tauri::command]
async fn sync_start(
    port: Option<u16>,
    workspace_path: Option<String>,
    workspace_identity: Option<String>,
    state: State<'_, AppState>,
) -> Result<serde_json::Value, String> {
    sync_api(
        &state,
        reqwest::Method::POST,
        "/api/sync/start",
        Some(serde_json::json!({
            "port": port,
            "workspacePath": workspace_path,
            "workspaceIdentity": workspace_identity,
        })),
    )
    .await
}

#[tauri::command]
async fn sync_refresh(
    port: Option<u16>,
    workspace_path: Option<String>,
    workspace_identity: Option<String>,
    state: State<'_, AppState>,
) -> Result<serde_json::Value, String> {
    sync_api(
        &state,
        reqwest::Method::POST,
        "/api/sync/refresh",
        Some(serde_json::json!({
            "port": port,
            "workspacePath": workspace_path,
            "workspaceIdentity": workspace_identity,
        })),
    )
    .await
}

#[tauri::command]
async fn sync_stop(state: State<'_, AppState>) -> Result<serde_json::Value, String> {
    sync_api(
        &state,
        reqwest::Method::POST,
        "/api/sync/stop",
        Some(serde_json::json!({})),
    )
    .await
}

#[tauri::command]
async fn sync_set_relay_url(
    url: Option<String>,
    state: State<'_, AppState>,
) -> Result<serde_json::Value, String> {
    sync_api(
        &state,
        reqwest::Method::POST,
        "/api/sync/relay-url",
        Some(serde_json::json!({ "url": url })),
    )
    .await
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    #[cfg(target_os = "linux")]
    {
        if std::env::var_os("GTK_USE_PORTAL").is_none() {
            std::env::set_var("GTK_USE_PORTAL", "1");
        }
    }

    oorty_core::telemetry::init_logging();

    let database_service = Arc::new(DatabaseService::new().expect("Failed to initialize database"));
    let sidecar = Arc::new(SidecarManager::new());
    let sidecar_exit_cleanup = Arc::clone(&sidecar);
    let initial_zoom_level = database_service
        .get_setting("desktop_zoom_level")
        .ok()
        .flatten()
        .and_then(|value| value.trim().parse::<i32>().ok())
        .map(commands::clamp_desktop_zoom_level)
        .unwrap_or(0);
    let http_client = reqwest::Client::builder()
        .connect_timeout(Duration::from_secs(10))
        .timeout(Duration::from_secs(30))
        .pool_idle_timeout(Duration::from_secs(90))
        .tcp_keepalive(Duration::from_secs(60))
        .build()
        .expect("Failed to initialize HTTP client");
    let runtime_manager = Arc::new(RuntimeManager::new());
    let remote_gateway = Arc::new(RemoteGateway::new());
    let tunnel_supervisor = Arc::new(TunnelSupervisor::with_runtime_manager(Arc::clone(
        &runtime_manager,
    )));
    let remote_gateway_exit_cleanup = Arc::clone(&remote_gateway);
    let tunnel_exit_cleanup = Arc::clone(&tunnel_supervisor);
    let updater = Arc::new(UpdaterManager::new(Arc::clone(&database_service)));
    let state = AppState {
        file_service: Arc::new(FileService::new()),
        file_watcher: Arc::new(FileWatcherService::new()),
        pty_manager: Arc::new(PtyManager::new()),
        git_service: Arc::new(GitService::new()),
        gguf: Arc::new(GgufSupervisor::with_runtime_manager(Arc::clone(&runtime_manager))),
        runtime_manager,
        remote_gateway,
        tunnel_supervisor,
        updater: Arc::clone(&updater),
        database_service,
        sidecar,
        cli_agents: Arc::new(CliAgentManager::new()),
        http_client,
        zoom_level: AtomicI32::new(initial_zoom_level),
    };

    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_shell::init())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_clipboard_manager::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .manage(state)
        .setup(|app| {
            let app_state = app.state::<AppState>();
            if let Ok(resource_dir) = app.path().resource_dir() {
                app_state.sidecar.set_resource_dir(resource_dir);
            }
            let emitter = TauriUpdateEmitter::new(app.handle().clone());
            app_state.updater.emit_pending_release_notes_if_any(&emitter);
            if app_state.updater.get_config().auto_check {
                let updater = Arc::clone(&app_state.updater);
                let http_client = app_state.http_client.clone();
                let startup_handle = app.handle().clone();
                tauri::async_runtime::spawn(async move {
                    let startup_emitter = TauriUpdateEmitter::new(startup_handle);
                    let _ = updater.check(&http_client, &startup_emitter, true).await;
                });
            }
            if let Some(window) = app.get_webview_window("main") {
                let zoom_level = app.state::<AppState>().zoom_level.load(std::sync::atomic::Ordering::Relaxed);
                let _ = window.set_zoom(commands::resolve_desktop_zoom_factor(zoom_level));

                let w = window.clone();
                let last_fullscreen = Arc::new(Mutex::new(window.is_fullscreen().unwrap_or(false)));
                window.on_window_event(move |event| {
                    match event {
                        tauri::WindowEvent::Resized(_) | tauri::WindowEvent::Focused(_) => {
                            let is_maximized = w.is_maximized().unwrap_or(false);
                            let is_fullscreen = w.is_fullscreen().unwrap_or(false);
                            let is_focused = w.is_focused().unwrap_or(true);

                            let mut previous = last_fullscreen.lock().unwrap();
                            if *previous != is_fullscreen {
                                *previous = is_fullscreen;
                                let _ = w.emit("oorty:window-fullscreen-changed", is_fullscreen);
                            }

                            let chrome_state = commands::resolve_window_chrome_state(
                                is_maximized,
                                is_fullscreen,
                                is_focused,
                            );
                            let _ = w.emit("oorty:window-chrome-state-changed", chrome_state);
                        }
                        _ => {}
                    }
                });
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            gguf_get_status,
            gguf_get_hardware,
            gguf_start,
            gguf_stop,
            sync_get_status,
            sync_start,
            sync_refresh,
            sync_stop,
            sync_set_relay_url,
            window_minimize,
            window_maximize,
            window_toggle_maximize,
            window_close,
            window_is_maximized,
            window_start_dragging,
            window_toggle_fullscreen,
            window_reset_size,
            get_desktop_window_chrome_state,
            get_desktop_zoom_level,
            get_window_controls_overlay_metrics,
            desktop_adjust_zoom,
            open_in_file_manager,
            open_in_editor,
            get_installed_editors,
            save_file,
            open_external_file,
            get_system_locale,
            set_application_locale,
            get_device_id,
            // Terminal Commands
            terminal_create,
            terminal_write,
            terminal_resize,
            terminal_dispose,
            // File Commands
            file_search_workspace,
            file_readdir,
            file_stat,
            file_read_text,
            file_read_range,
            file_write_text,
            file_ensure_dir,
            file_check_exists,
            file_resolve_path,
            // File Watcher Commands
            file_watch,
            file_unwatch,
            file_dispose_all,
            // Git Commands
            git_get_status,
            git_get_diff,
            git_get_branches,
            // Storage Commands
            storage_get_setting,
            storage_set_setting,
            // RPC Channel Plumbing
            rpc_init_channel,
            rpc_send_message,
            sidecar_ensure_ready,
            get_sidecar_url,
            // MCP User Directory
            mcp_load_from_user_directory,
            mcp_save_to_user_directory,
            mcp_migrate_legacy_common,
            // CLI Agents
            cli_agents_list,
            cli_agent_start,
            cli_agent_stop,
            cli_agent_models,
            // AIF v4.1 Native Memory
            aif_inspect,
            aif_read_block,
            aif_append_note,
            aif_search,
            // Google Harness² Engine
            harness2_recall,
            harness2_probe,
            harness2_commit,
            // Nyx-Image ONNX Diffusion
            nyx_detect_model,
            nyx_generate,
            // Sednium Rosette Gateway
            rosette_chat,
            rosette_orchestrate,
            rosette_list_models,
            // App Auto-Updater
            updater_get_config,
            updater_set_config,
            updater_get_state,
            updater_check,
            updater_download,
            updater_cancel_download,
            updater_skip_version,
            updater_install,
            updater_acknowledge_release_notes,
            // Dynamic Runtime Binary Upgrader
            runtime_list_status,
            runtime_install,
            runtime_rollback,
            // Self-Hosted Remote Gateway & Tunnel Supervisor
            remote_gateway_start,
            remote_gateway_stop,
            remote_gateway_status,
            remote_tunnel_start,
            remote_tunnel_stop,
        ])
        .build(tauri::generate_context!())
        .expect("error while building oorty tauri application")
        .run(move |_app, event| {
            if let tauri::RunEvent::Exit = event {
                tunnel_exit_cleanup.stop();
                let _ = remote_gateway_exit_cleanup.stop();
                sidecar_exit_cleanup.stop();
            }
        });
}
