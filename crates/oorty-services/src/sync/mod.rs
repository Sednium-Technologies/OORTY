pub mod tunnel;

use crate::aif::{compute_hmac, constant_time_eq, derive_block_key, AifStore, ChaCha20Cipher};
use axum::{
    body::Body,
    extract::{
        ws::{Message as AxumWsMessage, WebSocket, WebSocketUpgrade},
        DefaultBodyLimit, Query, State,
    },
    http::{header, HeaderMap, HeaderName, HeaderValue, Method, StatusCode},
    response::{IntoResponse, Response},
    routing::{get, post},
    Json, Router,
};
use base64::{engine::general_purpose::{STANDARD as BASE64_STD, URL_SAFE_NO_PAD}, Engine as _};
use futures_util::{SinkExt, StreamExt};
use oorty_core::error::{OortyError, Result};
use rand::RngCore;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::collections::HashMap;
use std::net::SocketAddr;
use std::path::{Component, Path, PathBuf};
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};
use std::time::UNIX_EPOCH;
use tokio::sync::broadcast;
use tokio_tungstenite::tungstenite::Message as TungsteniteMessage;
use tower_http::cors::{AllowOrigin, CorsLayer};

pub use tunnel::{
    build_lan_direct_status, build_user_relay_ws_url, chunk_tunnel_payload, detect_lan_ip,
    parse_bore_tunnel_url, parse_cloudflared_tunnel_url, parse_tunnel_frame,
    validate_user_sync_relay_url, QuickTunnelProvider, ReassembledTunnelPayload, TunnelAckFrame,
    TunnelChunkFrame, TunnelFrame, TunnelFrameKind, TunnelFrameReassembler, TunnelReassemblyStep,
    TunnelStartRequest, TunnelStatus, TunnelSupervisor, TunnelTransportMode,
    DEFAULT_TUNNEL_CHUNK_BYTES, MAX_TUNNEL_CHUNK_BYTES, OORTY_SYNC_RELAY_PATH,
    OORTY_TUNNEL_FRAME_PROTOCOL, OORTY_TUNNEL_FRAME_VERSION,
};

const MAX_UPLOAD_BODY_BYTES: usize = 64 * 1024 * 1024;
const MAX_PAIRING_CODE_FAILURES: usize = 5;
const AIF_KEY_WRAP_DOMAIN: &[u8] = b"oorty-remote-aif-device-key-v1";

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct OortyLANSyncStatus {
    pub active: bool,
    pub port: u16,
    pub local_ip: String,
    pub qr_payload: String,
    pub connected_clients: usize,
    pub pairing_code: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub pairing_secret: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub auth_token: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub dist_dir: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub workspace_root: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub upstream_ws_url: Option<String>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RemoteGatewayConfig {
    #[serde(default)]
    pub port: Option<u16>,
    #[serde(default)]
    pub dist_dir: Option<PathBuf>,
    #[serde(default)]
    pub workspace_root: Option<PathBuf>,
    #[serde(default)]
    pub upstream_ws_url: Option<String>,
    #[serde(default)]
    pub pairing_secret: Option<String>,
    #[serde(default)]
    pub aif_home_dir: Option<PathBuf>,
    #[serde(default)]
    pub auth_token: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RemoteFileEntry {
    pub name: String,
    pub path: String,
    pub kind: String,
    pub size: u64,
    pub modified_ms: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RemoteFileListResponse {
    pub path: String,
    pub entries: Vec<RemoteFileEntry>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RemoteFileUploadEntry {
    pub path: String,
    pub size: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RemoteFileUploadResponse {
    pub ok: bool,
    pub path: String,
    pub size: usize,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub paths: Vec<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub files: Vec<RemoteFileUploadEntry>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EncryptedAifDeviceKeyPayload {
    pub algorithm: String,
    pub salt: String,
    pub nonce: String,
    pub ciphertext: String,
    pub mac_tag: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PairingExchangeRequest {
    #[serde(default)]
    pub pairing_code: Option<String>,
    #[serde(default)]
    pub secret: Option<String>,
    pub client_device_id: String,
    pub client_nonce: String,
    #[serde(default)]
    pub include_aif_device_key: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PairingExchangeResponse {
    pub paired: bool,
    pub pairing_fingerprint: String,
    pub aif_device_key_included: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub encrypted_aif_device_key: Option<EncryptedAifDeviceKeyPayload>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub auth_token: Option<String>,
}

#[derive(Default)]
struct PairingRateLimiter {
    failed_code_attempts: usize,
    code_locked: bool,
}

#[derive(Clone)]
struct GatewayAppState {
    dist_dir: Option<PathBuf>,
    workspace_root: Option<PathBuf>,
    upstream_ws_url: Option<String>,
    pairing_code: String,
    pairing_secret: String,
    aif_home_dir: Option<PathBuf>,
    auth_token: String,
    pairing_limiter: Arc<Mutex<PairingRateLimiter>>,
    connected_clients: Arc<AtomicUsize>,
    status: Arc<Mutex<OortyLANSyncStatus>>,
}

struct ClientConnectionGuard {
    counter: Arc<AtomicUsize>,
    status: Arc<Mutex<OortyLANSyncStatus>>,
}

impl ClientConnectionGuard {
    fn new(counter: Arc<AtomicUsize>, status: Arc<Mutex<OortyLANSyncStatus>>) -> Self {
        let count = counter.fetch_add(1, Ordering::SeqCst) + 1;
        if let Ok(mut guard) = status.lock() {
            guard.connected_clients = count;
        }
        Self { counter, status }
    }
}

impl Drop for ClientConnectionGuard {
    fn drop(&mut self) {
        let count = self.counter.fetch_sub(1, Ordering::SeqCst).saturating_sub(1);
        if let Ok(mut guard) = self.status.lock() {
            guard.connected_clients = count;
        }
    }
}

fn default_dist_dir() -> Option<PathBuf> {
    let manifest_dist = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("../../pc/apps/oorty-desktop-tauri/dist");
    if manifest_dist.is_dir() {
        return Some(manifest_dist);
    }
    if let Ok(cwd) = std::env::current_dir() {
        let cwd_dist = cwd.join("pc/apps/oorty-desktop-tauri/dist");
        if cwd_dist.is_dir() {
            return Some(cwd_dist);
        }
    }
    None
}

/// Generates a random 32-byte URL-safe token.
pub fn generate_random_token() -> String {
    let mut bytes = [0u8; 32];
    rand::rng().fill_bytes(&mut bytes);
    URL_SAFE_NO_PAD.encode(bytes)
}

fn generate_pairing_secret() -> String {
    generate_random_token()
}

fn resolve_auth_token(provided: Option<String>) -> String {
    provided
        .map(|t| t.trim().to_string())
        .filter(|t| !t.is_empty())
        .unwrap_or_else(generate_random_token)
}

fn pairing_fingerprint(secret: &str) -> String {
    let digest = Sha256::digest(secret.as_bytes());
    hex::encode(&digest[..8])
}

fn derive_aif_wrap_keys(
    pairing_secret: &str,
    client_device_id: &str,
    client_nonce: &str,
    salt: &[u8; 16],
) -> ([u8; 32], [u8; 32]) {
    let mut root_hasher = Sha256::new();
    root_hasher.update(AIF_KEY_WRAP_DOMAIN);
    root_hasher.update(pairing_secret.as_bytes());
    root_hasher.update(b"\0");
    root_hasher.update(client_device_id.as_bytes());
    root_hasher.update(b"\0");
    root_hasher.update(client_nonce.as_bytes());
    let shared_secret: [u8; 32] = root_hasher.finalize().into();

    let enc_key = derive_block_key(&shared_secret, salt);

    let mut mac_hasher = Sha256::new();
    mac_hasher.update(shared_secret);
    mac_hasher.update(salt);
    mac_hasher.update(b"mac");
    let mac_key: [u8; 32] = mac_hasher.finalize().into();
    (enc_key, mac_key)
}

/// Encrypts a 32-byte `aif_device.key` for consent-gated pairing exchange.
pub fn encrypt_aif_device_key_payload(
    pairing_secret: &str,
    master_key: &[u8; 32],
    client_device_id: &str,
    client_nonce: &str,
) -> EncryptedAifDeviceKeyPayload {
    let mut salt = [0u8; 16];
    let mut nonce = [0u8; 12];
    rand::rng().fill_bytes(&mut salt);
    rand::rng().fill_bytes(&mut nonce);

    let (enc_key, mac_key) =
        derive_aif_wrap_keys(pairing_secret, client_device_id, client_nonce, &salt);
    let ciphertext = ChaCha20Cipher::new(enc_key, nonce).encrypt_decrypt(master_key);

    let mut mac_input = Vec::with_capacity(16 + 12 + ciphertext.len());
    mac_input.extend_from_slice(&salt);
    mac_input.extend_from_slice(&nonce);
    mac_input.extend_from_slice(&ciphertext);
    let mac_tag = compute_hmac(&mac_key, &mac_input);

    EncryptedAifDeviceKeyPayload {
        algorithm: "chacha20-hmac-sha256".to_string(),
        salt: URL_SAFE_NO_PAD.encode(salt),
        nonce: URL_SAFE_NO_PAD.encode(nonce),
        ciphertext: URL_SAFE_NO_PAD.encode(ciphertext),
        mac_tag: hex::encode(mac_tag),
    }
}

/// Decrypts and authenticates an `EncryptedAifDeviceKeyPayload` received from pairing exchange.
pub fn decrypt_aif_device_key_payload(
    pairing_secret: &str,
    payload: &EncryptedAifDeviceKeyPayload,
    client_device_id: &str,
    client_nonce: &str,
) -> std::result::Result<[u8; 32], String> {
    if payload.algorithm != "chacha20-hmac-sha256" {
        return Err(format!("Unsupported algorithm: {}", payload.algorithm));
    }
    let salt_vec = URL_SAFE_NO_PAD
        .decode(&payload.salt)
        .map_err(|e| format!("Invalid salt: {}", e))?;
    let nonce_vec = URL_SAFE_NO_PAD
        .decode(&payload.nonce)
        .map_err(|e| format!("Invalid nonce: {}", e))?;
    let ciphertext = URL_SAFE_NO_PAD
        .decode(&payload.ciphertext)
        .map_err(|e| format!("Invalid ciphertext: {}", e))?;
    let expected_mac =
        hex::decode(&payload.mac_tag).map_err(|e| format!("Invalid mac_tag: {}", e))?;

    let salt: [u8; 16] = salt_vec
        .try_into()
        .map_err(|_| "Invalid salt length".to_string())?;
    let nonce: [u8; 12] = nonce_vec
        .try_into()
        .map_err(|_| "Invalid nonce length".to_string())?;

    let (enc_key, mac_key) =
        derive_aif_wrap_keys(pairing_secret, client_device_id, client_nonce, &salt);
    let mut mac_input = Vec::with_capacity(16 + 12 + ciphertext.len());
    mac_input.extend_from_slice(&salt);
    mac_input.extend_from_slice(&nonce);
    mac_input.extend_from_slice(&ciphertext);
    let actual_mac = compute_hmac(&mac_key, &mac_input);

    if !constant_time_eq(&actual_mac, &expected_mac) {
        return Err("MAC verification failed for transferred aif_device.key".to_string());
    }

    let plaintext = ChaCha20Cipher::new(enc_key, nonce).encrypt_decrypt(&ciphertext);
    plaintext
        .try_into()
        .map_err(|_| "Decrypted aif_device.key must be 32 bytes".to_string())
}

pub struct LANSyncService {
    status: Arc<Mutex<OortyLANSyncStatus>>,
    shutdown_tx: Arc<Mutex<Option<broadcast::Sender<()>>>>,
    connected_clients: Arc<AtomicUsize>,
}

pub type RemoteGateway = LANSyncService;

impl Default for LANSyncService {
    fn default() -> Self {
        Self::new()
    }
}

impl Drop for LANSyncService {
    fn drop(&mut self) {
        let _ = self.stop();
    }
}

impl LANSyncService {
    pub fn new() -> Self {
        Self {
            status: Arc::new(Mutex::new(OortyLANSyncStatus {
                active: false,
                port: 3842,
                local_ip: "127.0.0.1".to_string(),
                qr_payload: "".to_string(),
                connected_clients: 0,
                pairing_code: None,
                pairing_secret: None,
                auth_token: None,
                dist_dir: None,
                workspace_root: None,
                upstream_ws_url: None,
            })),
            shutdown_tx: Arc::new(Mutex::new(None)),
            connected_clients: Arc::new(AtomicUsize::new(0)),
        }
    }

    pub fn get_status(&self) -> OortyLANSyncStatus {
        self.status.lock().unwrap().clone()
    }

    pub fn start(&self, port: Option<u16>) -> Result<OortyLANSyncStatus> {
        let config = RemoteGatewayConfig {
            port,
            ..Default::default()
        };
        if tokio::runtime::Handle::try_current().is_ok() {
            let port = config.port.unwrap_or(3842);
            let pairing_code = format!("{:06}", fastrand::u32(100_000..999_999));
            let pairing_secret = generate_pairing_secret();
            let auth_token = resolve_auth_token(config.auth_token);
            let local_ip = detect_lan_ip();
            let qr_payload = format!(
                "oorty://sync?host={}&port={}&code={}&secret={}&surface=mobile-remote",
                local_ip, port, pairing_code, pairing_secret
            );
            let (shutdown_tx, mut shutdown_rx) = broadcast::channel(1);
            *self.shutdown_tx.lock().unwrap() = Some(shutdown_tx);
            let dist_dir = config.dist_dir.or_else(default_dist_dir);
            let new_status = OortyLANSyncStatus {
                active: true,
                port,
                local_ip,
                qr_payload,
                connected_clients: 0,
                pairing_code: Some(pairing_code.clone()),
                pairing_secret: Some(pairing_secret.clone()),
                auth_token: Some(auth_token.clone()),
                dist_dir: dist_dir.as_ref().map(|p| p.to_string_lossy().into_owned()),
                workspace_root: config
                    .workspace_root
                    .as_ref()
                    .map(|p| p.to_string_lossy().into_owned()),
                upstream_ws_url: config.upstream_ws_url.clone(),
            };
            *self.status.lock().unwrap() = new_status.clone();
            let app = build_gateway_router(GatewayAppState {
                dist_dir,
                workspace_root: config.workspace_root,
                upstream_ws_url: config.upstream_ws_url,
                pairing_code,
                pairing_secret,
                aif_home_dir: config.aif_home_dir,
                auth_token,
                pairing_limiter: Arc::new(Mutex::new(PairingRateLimiter::default())),
                connected_clients: Arc::clone(&self.connected_clients),
                status: Arc::clone(&self.status),
            });
            let addr = SocketAddr::from(([0, 0, 0, 0], port));
            tokio::spawn(async move {
                let listener = match tokio::net::TcpListener::bind(addr).await {
                    Ok(l) => l,
                    Err(_) => return,
                };
                let server = axum::serve(listener, app);
                tokio::select! {
                    _ = server => {},
                    _ = shutdown_rx.recv() => {},
                }
            });
            Ok(new_status)
        } else {
            let rt = tokio::runtime::Runtime::new().map_err(OortyError::Io)?;
            rt.block_on(self.start_gateway(config))
        }
    }

    pub async fn start_gateway(&self, config: RemoteGatewayConfig) -> Result<OortyLANSyncStatus> {
        {
            let shutdown_guard = self.shutdown_tx.lock().unwrap();
            if shutdown_guard.is_some() {
                return Ok(self.get_status());
            }
        }

        let requested_port = config.port.unwrap_or(3842);
        let addr = SocketAddr::from(([0, 0, 0, 0], requested_port));
        let listener = tokio::net::TcpListener::bind(addr)
            .await
            .map_err(|e| OortyError::Sync(format!("Failed to bind gateway {}: {}", addr, e)))?;
        let bound_port = listener
            .local_addr()
            .map_err(|e| OortyError::Sync(format!("Failed to inspect bound port: {}", e)))?
            .port();

        let pairing_code = format!("{:06}", fastrand::u32(100_000..999_999));
        let pairing_secret = config
            .pairing_secret
            .filter(|s| !s.trim().is_empty())
            .unwrap_or_else(generate_pairing_secret);
        let auth_token = resolve_auth_token(config.auth_token);
        let local_ip = detect_lan_ip();
        let qr_payload = format!(
            "oorty://sync?host={}&port={}&code={}&secret={}&surface=mobile-remote",
            local_ip, bound_port, pairing_code, pairing_secret
        );

        let dist_dir = config.dist_dir.or_else(default_dist_dir);
        let new_status = OortyLANSyncStatus {
            active: true,
            port: bound_port,
            local_ip,
            qr_payload,
            connected_clients: 0,
            pairing_code: Some(pairing_code.clone()),
            pairing_secret: Some(pairing_secret.clone()),
            auth_token: Some(auth_token.clone()),
            dist_dir: dist_dir.as_ref().map(|p| p.to_string_lossy().into_owned()),
            workspace_root: config
                .workspace_root
                .as_ref()
                .map(|p| p.to_string_lossy().into_owned()),
            upstream_ws_url: config.upstream_ws_url.clone(),
        };
        *self.status.lock().unwrap() = new_status.clone();

        let (shutdown_tx, mut shutdown_rx) = broadcast::channel(1);
        *self.shutdown_tx.lock().unwrap() = Some(shutdown_tx);

        let app = build_gateway_router(GatewayAppState {
            dist_dir,
            workspace_root: config.workspace_root,
            upstream_ws_url: config.upstream_ws_url,
            pairing_code,
            pairing_secret,
            aif_home_dir: config.aif_home_dir,
            auth_token,
            pairing_limiter: Arc::new(Mutex::new(PairingRateLimiter::default())),
            connected_clients: Arc::clone(&self.connected_clients),
            status: Arc::clone(&self.status),
        });

        tokio::spawn(async move {
            let server = axum::serve(listener, app);
            tokio::select! {
                _ = server => {},
                _ = shutdown_rx.recv() => {},
            }
        });

        Ok(new_status)
    }

    pub fn stop(&self) -> Result<OortyLANSyncStatus> {
        let mut shutdown_guard = self.shutdown_tx.lock().unwrap();
        if let Some(tx) = shutdown_guard.take() {
            let _ = tx.send(());
        }
        self.connected_clients.store(0, Ordering::SeqCst);

        let new_status = OortyLANSyncStatus {
            active: false,
            port: 3842,
            local_ip: "127.0.0.1".to_string(),
            qr_payload: "".to_string(),
            connected_clients: 0,
            pairing_code: None,
            pairing_secret: None,
            auth_token: None,
            dist_dir: None,
            workspace_root: None,
            upstream_ws_url: None,
        };

        *self.status.lock().unwrap() = new_status.clone();
        Ok(new_status)
    }
}

pub fn is_allowed_gateway_origin(origin: &str) -> bool {
    let trimmed = origin.trim();
    let Ok(url) = reqwest::Url::parse(trimmed) else {
        return false;
    };
    if !url.username().is_empty() || url.password().is_some() {
        return false;
    }
    let Some(host) = url.host_str() else {
        return false;
    };
    match url.scheme() {
        "http" => {
            host.eq_ignore_ascii_case("localhost")
                || host == "127.0.0.1"
                || host == "[::1]"
                || host == "::1"
        }
        "tauri" => host.eq_ignore_ascii_case("localhost"),
        "https" => host.eq_ignore_ascii_case("tauri.localhost"),
        _ => false,
    }
}

fn build_gateway_router(state: GatewayAppState) -> Router {
    let cors = CorsLayer::new()
        .allow_origin(AllowOrigin::predicate(|origin, _| {
            origin
                .to_str()
                .map(is_allowed_gateway_origin)
                .unwrap_or(false)
        }))
        .allow_methods([Method::GET, Method::POST, Method::OPTIONS])
        .allow_headers([
            header::AUTHORIZATION,
            header::CONTENT_TYPE,
            header::ACCEPT,
            header::COOKIE,
            HeaderName::from_static("x-oorty-file-path"),
        ])
        .allow_credentials(true);

    Router::new()
        .route("/health", get(|| async { "OK" }))
        .route("/ws", get(ws_upgrade_handler))
        .route("/api/remote/files/list", get(remote_files_list_handler))
        .route("/api/remote/files/download", get(remote_files_download_handler))
        .route(
            "/api/remote/files/upload",
            post(remote_files_upload_handler).layer(DefaultBodyLimit::max(MAX_UPLOAD_BODY_BYTES)),
        )
        .route("/api/remote/pairing/exchange", post(pairing_exchange_handler))
        .fallback(get(serve_static_dist_handler))
        .layer(cors)
        .with_state(state)
}

fn extract_gateway_cookie_token<'a>(headers: &'a HeaderMap) -> Option<&'a str> {
    let cookie_header = headers.get(header::COOKIE)?.to_str().ok()?;
    for part in cookie_header.split(';') {
        let trimmed = part.trim();
        let Some((name, val)) = trimmed.split_once('=') else {
            continue;
        };
        let key = name.trim();
        if matches!(
            key,
            "oorty_remote_session" | "oorty_gateway_token" | "oorty_auth_token" | "token"
        ) {
            return Some(val.trim());
        }
    }
    None
}

fn check_bearer_auth(headers: &HeaderMap, expected_token: &str) -> std::result::Result<(), StatusCode> {
    if expected_token.trim().is_empty() {
        return Err(StatusCode::UNAUTHORIZED);
    }
    if let Some(auth) = headers
        .get(header::AUTHORIZATION)
        .and_then(|v| v.to_str().ok())
    {
        let provided = auth.strip_prefix("Bearer ").unwrap_or(auth).trim();
        return if constant_time_eq(provided.as_bytes(), expected_token.as_bytes()) {
            Ok(())
        } else {
            Err(StatusCode::UNAUTHORIZED)
        };
    }
    if let Some(cookie_token) = extract_gateway_cookie_token(headers) {
        if constant_time_eq(cookie_token.as_bytes(), expected_token.as_bytes()) {
            return Ok(());
        }
    }
    Err(StatusCode::UNAUTHORIZED)
}

fn check_ws_auth(
    headers: &HeaderMap,
    query: &HashMap<String, String>,
    expected_token: &str,
) -> std::result::Result<Option<String>, StatusCode> {
    if expected_token.trim().is_empty() {
        return Err(StatusCode::UNAUTHORIZED);
    }
    if check_bearer_auth(headers, expected_token).is_ok() {
        return Ok(None);
    }
    if let Some(q_token) = query.get("token").map(String::as_str) {
        if constant_time_eq(q_token.trim().as_bytes(), expected_token.as_bytes()) {
            return Ok(None);
        }
    }
    if let Some(protos) = headers
        .get(header::SEC_WEBSOCKET_PROTOCOL)
        .and_then(|v| v.to_str().ok())
    {
        for proto in protos.split(',').map(str::trim).filter(|s| !s.is_empty()) {
            let candidate = proto
                .strip_prefix("bearer.")
                .or_else(|| proto.strip_prefix("oorty-bearer."))
                .unwrap_or(proto);
            if constant_time_eq(candidate.as_bytes(), expected_token.as_bytes()) {
                return Ok(Some(proto.to_string()));
            }
        }
    }
    Err(StatusCode::UNAUTHORIZED)
}

async fn ws_upgrade_handler(
    ws: WebSocketUpgrade,
    headers: HeaderMap,
    Query(query): Query<HashMap<String, String>>,
    State(state): State<GatewayAppState>,
) -> std::result::Result<Response, StatusCode> {
    if let Some(origin_header) = headers.get(header::ORIGIN) {
        let origin_str = origin_header.to_str().map_err(|_| StatusCode::FORBIDDEN)?;
        if !is_allowed_gateway_origin(origin_str) {
            return Err(StatusCode::FORBIDDEN);
        }
    }
    let matched_subprotocol = check_ws_auth(&headers, &query, &state.auth_token)?;
    let upgrade = match matched_subprotocol {
        Some(proto) => ws.protocols([proto]),
        None => ws,
    };
    Ok(upgrade.on_upgrade(move |socket| handle_ws_connection(socket, state)))
}

async fn handle_ws_connection(mut client_ws: WebSocket, state: GatewayAppState) {
    let _guard = ClientConnectionGuard::new(
        Arc::clone(&state.connected_clients),
        Arc::clone(&state.status),
    );

    if let Some(upstream_url) = state.upstream_ws_url.as_deref() {
        if let Ok((upstream_ws, _)) = tokio_tungstenite::connect_async(upstream_url).await {
            let (mut client_tx, mut client_rx) = client_ws.split();
            let (mut upstream_tx, mut upstream_rx) = upstream_ws.split();

            loop {
                tokio::select! {
                    inbound = client_rx.next() => {
                        match inbound {
                            Some(Ok(msg)) => {
                                let Some(mapped) = axum_to_tungstenite(msg) else {
                                    let _ = upstream_tx.send(TungsteniteMessage::Close(None)).await;
                                    break;
                                };
                                if upstream_tx.send(mapped).await.is_err() {
                                    break;
                                }
                            }
                            _ => break,
                        }
                    }
                    outbound = upstream_rx.next() => {
                        match outbound {
                            Some(Ok(msg)) => {
                                match tungstenite_to_axum(msg) {
                                    Some(mapped) => {
                                        if client_tx.send(mapped).await.is_err() {
                                            break;
                                        }
                                    }
                                    None => {
                                        let _ = client_tx.send(AxumWsMessage::Close(None)).await;
                                        break;
                                    }
                                }
                            }
                            _ => break,
                        }
                    }
                }
            }
            return;
        }
    }

    // Standalone control/echo fallback when no AgentSidecarBridge upstream URL is configured.
    while let Some(Ok(msg)) = client_ws.recv().await {
        match msg {
            AxumWsMessage::Ping(payload) => {
                if client_ws.send(AxumWsMessage::Pong(payload)).await.is_err() {
                    break;
                }
            }
            AxumWsMessage::Pong(_) => {}
            AxumWsMessage::Close(_) => break,
            other => {
                if client_ws.send(other).await.is_err() {
                    break;
                }
            }
        }
    }
}

fn axum_to_tungstenite(msg: AxumWsMessage) -> Option<TungsteniteMessage> {
    match msg {
        AxumWsMessage::Text(text) => Some(TungsteniteMessage::Text(text.to_string().into())),
        AxumWsMessage::Binary(bytes) => Some(TungsteniteMessage::Binary(bytes)),
        AxumWsMessage::Ping(bytes) => Some(TungsteniteMessage::Ping(bytes)),
        AxumWsMessage::Pong(bytes) => Some(TungsteniteMessage::Pong(bytes)),
        AxumWsMessage::Close(_) => None,
    }
}

fn tungstenite_to_axum(msg: TungsteniteMessage) -> Option<AxumWsMessage> {
    match msg {
        TungsteniteMessage::Text(text) => Some(AxumWsMessage::Text(text.to_string().into())),
        TungsteniteMessage::Binary(bytes) => Some(AxumWsMessage::Binary(bytes)),
        TungsteniteMessage::Ping(bytes) => Some(AxumWsMessage::Ping(bytes)),
        TungsteniteMessage::Pong(bytes) => Some(AxumWsMessage::Pong(bytes)),
        TungsteniteMessage::Close(_) => None,
        TungsteniteMessage::Frame(_) => None,
    }
}

/// Validates and resolves a workspace-relative path, rejecting `..`, absolute paths,
/// and symlink escapes outside `workspace_root` with `403 Forbidden`.
fn resolve_jailed_workspace_path(
    workspace_root: Option<&Path>,
    raw_rel: &str,
    allow_root: bool,
    must_exist: bool,
) -> std::result::Result<(PathBuf, PathBuf), StatusCode> {
    let Some(root) = workspace_root else {
        return Err(StatusCode::FORBIDDEN);
    };
    let canonical_root = std::fs::canonicalize(root).map_err(|_| StatusCode::FORBIDDEN)?;
    let trimmed = raw_rel.trim();
    if trimmed.contains('\0') || trimmed.contains('\\') {
        return Err(StatusCode::FORBIDDEN);
    }

    let rel_input = if trimmed.is_empty() || trimmed == "." {
        if allow_root {
            Path::new("")
        } else {
            return Err(StatusCode::BAD_REQUEST);
        }
    } else {
        Path::new(trimmed)
    };

    let mut clean_rel = PathBuf::new();
    for comp in rel_input.components() {
        match comp {
            Component::Normal(part) => clean_rel.push(part),
            Component::CurDir => {}
            Component::ParentDir | Component::RootDir | Component::Prefix(_) => {
                return Err(StatusCode::FORBIDDEN);
            }
        }
    }

    if clean_rel.as_os_str().is_empty() && !allow_root {
        return Err(StatusCode::BAD_REQUEST);
    }

    let candidate = if clean_rel.as_os_str().is_empty() {
        canonical_root.clone()
    } else {
        canonical_root.join(&clean_rel)
    };

    if must_exist {
        let canonical_target = match std::fs::canonicalize(&candidate) {
            Ok(p) => p,
            Err(err) if err.kind() == std::io::ErrorKind::NotFound => {
                return Err(StatusCode::NOT_FOUND);
            }
            Err(_) => return Err(StatusCode::FORBIDDEN),
        };
        if !canonical_target.starts_with(&canonical_root) {
            return Err(StatusCode::FORBIDDEN);
        }
        return Ok((canonical_root, canonical_target));
    }

    // For writes/uploads where target or intermediate directories may not exist yet:
    // 1. Every existing prefix must not be a symlink pointing outside `canonical_root`.
    let mut probe = canonical_root.clone();
    for comp in clean_rel.components() {
        probe.push(comp);
        if let Ok(meta) = std::fs::symlink_metadata(&probe) {
            if meta.file_type().is_symlink() {
                let resolved = std::fs::canonicalize(&probe).map_err(|_| StatusCode::FORBIDDEN)?;
                if !resolved.starts_with(&canonical_root) {
                    return Err(StatusCode::FORBIDDEN);
                }
            }
        }
    }

    // 2. The deepest existing ancestor must canonicalize inside `canonical_root`.
    let mut ancestor = candidate.as_path();
    while !ancestor.exists() {
        ancestor = ancestor.parent().ok_or(StatusCode::FORBIDDEN)?;
    }
    let canonical_ancestor = std::fs::canonicalize(ancestor).map_err(|_| StatusCode::FORBIDDEN)?;
    if !canonical_ancestor.starts_with(&canonical_root) {
        return Err(StatusCode::FORBIDDEN);
    }

    Ok((canonical_root, candidate))
}

async fn remote_files_list_handler(
    headers: HeaderMap,
    Query(query): Query<HashMap<String, String>>,
    State(state): State<GatewayAppState>,
) -> std::result::Result<Json<RemoteFileListResponse>, StatusCode> {
    check_bearer_auth(&headers, &state.auth_token)?;
    let rel = query.get("path").map(String::as_str).unwrap_or(".");
    let (canonical_root, target_dir) =
        resolve_jailed_workspace_path(state.workspace_root.as_deref(), rel, true, true)?;
    if !target_dir.is_dir() {
        return Err(StatusCode::BAD_REQUEST);
    }

    let mut entries = Vec::new();
    let read_dir = std::fs::read_dir(&target_dir).map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;
    for item in read_dir.flatten() {
        let Ok(meta) = item.metadata() else {
            continue;
        };
        let entry_path = item.path();
        if let Ok(canonical_entry) = std::fs::canonicalize(&entry_path) {
            if !canonical_entry.starts_with(&canonical_root) {
                continue;
            }
        }
        let rel_str = entry_path
            .strip_prefix(&canonical_root)
            .unwrap_or(&entry_path)
            .to_string_lossy()
            .replace('\\', "/");
        let modified_ms = meta
            .modified()
            .ok()
            .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
            .map(|d| d.as_millis() as u64)
            .unwrap_or(0);
        entries.push(RemoteFileEntry {
            name: item.file_name().to_string_lossy().into_owned(),
            path: rel_str,
            kind: if meta.is_dir() {
                "directory".to_string()
            } else {
                "file".to_string()
            },
            size: meta.len(),
            modified_ms,
        });
    }
    entries.sort_by(|a, b| a.kind.cmp(&b.kind).then_with(|| a.name.cmp(&b.name)));

    let rel_dir = target_dir
        .strip_prefix(&canonical_root)
        .unwrap_or(Path::new(""))
        .to_string_lossy()
        .replace('\\', "/");
    Ok(Json(RemoteFileListResponse {
        path: if rel_dir.is_empty() {
            ".".to_string()
        } else {
            rel_dir
        },
        entries,
    }))
}

async fn remote_files_download_handler(
    headers: HeaderMap,
    Query(query): Query<HashMap<String, String>>,
    State(state): State<GatewayAppState>,
) -> std::result::Result<Response, StatusCode> {
    check_bearer_auth(&headers, &state.auth_token)?;
    let rel = query.get("path").map(String::as_str).unwrap_or("");
    let (_canonical_root, target_file) =
        resolve_jailed_workspace_path(state.workspace_root.as_deref(), rel, false, true)?;
    if !target_file.is_file() {
        return Err(StatusCode::NOT_FOUND);
    }

    let bytes = std::fs::read(&target_file).map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;
    let filename = target_file
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or("download.bin");
    let content_type = guess_mime_type(&target_file);

    Response::builder()
        .status(StatusCode::OK)
        .header(header::CONTENT_TYPE, content_type)
        .header(
            header::CONTENT_DISPOSITION,
            format!("attachment; filename=\"{}\"", filename.replace('"', "_")),
        )
        .body(Body::from(bytes))
        .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct JsonUploadBody {
    path: String,
    #[serde(default)]
    content_base64: Option<String>,
    #[serde(default)]
    content: Option<String>,
}

struct ParsedMultipartFile {
    filename: String,
    data: Vec<u8>,
}

fn find_subslice(haystack: &[u8], needle: &[u8]) -> Option<usize> {
    if needle.is_empty() || haystack.len() < needle.len() {
        return None;
    }
    haystack.windows(needle.len()).position(|w| w == needle)
}

fn extract_multipart_boundary(content_type: &str) -> Option<String> {
    let mut parts = content_type.split(';');
    let media_type = parts.next()?.trim();
    if !media_type.eq_ignore_ascii_case("multipart/form-data") {
        return None;
    }
    for param in parts {
        let trimmed = param.trim();
        if let Some((key, val)) = trimmed.split_once('=') {
            if key.trim().eq_ignore_ascii_case("boundary") {
                let unquoted = val.trim().trim_matches('"').trim();
                if !unquoted.is_empty() {
                    return Some(unquoted.to_string());
                }
            }
        }
    }
    None
}

fn extract_header_param(header_line: &str, key: &str) -> Option<String> {
    for param in header_line.split(';').skip(1) {
        let trimmed = param.trim();
        if let Some((k, v)) = trimmed.split_once('=') {
            if k.trim().eq_ignore_ascii_case(key) {
                let val = v.trim();
                let unquoted = if val.starts_with('"') && val.ends_with('"') && val.len() >= 2 {
                    &val[1..val.len() - 1]
                } else {
                    val
                };
                return Some(unquoted.to_string());
            }
        }
    }
    None
}

fn sanitize_multipart_filename(raw: &str) -> std::result::Result<String, StatusCode> {
    if raw.contains('\0') || raw.contains('\r') || raw.contains('\n') || raw.contains("..") {
        return Err(StatusCode::FORBIDDEN);
    }
    let trimmed = raw.trim().trim_start_matches(['/', '\\']);
    let leaf = trimmed.rsplit(['/', '\\']).next().unwrap_or("").trim();
    if leaf.is_empty() || leaf == "." || leaf == ".." {
        return Err(StatusCode::BAD_REQUEST);
    }
    Ok(leaf.to_string())
}

fn parse_multipart_files(
    body: &[u8],
    boundary: &str,
) -> std::result::Result<Vec<ParsedMultipartFile>, StatusCode> {
    let delimiter = format!("--{boundary}");
    let delim_bytes = delimiter.as_bytes();
    let mut cursor = find_subslice(body, delim_bytes).ok_or(StatusCode::BAD_REQUEST)?;
    cursor += delim_bytes.len();

    let mut files = Vec::new();
    while cursor < body.len() {
        if body[cursor..].starts_with(b"--") {
            break;
        }
        if body[cursor..].starts_with(b"\r\n") {
            cursor += 2;
        } else if body[cursor..].starts_with(b"\n") {
            cursor += 1;
        } else {
            return Err(StatusCode::BAD_REQUEST);
        }

        let next_rel = find_subslice(&body[cursor..], delim_bytes).ok_or(StatusCode::BAD_REQUEST)?;
        let mut part = &body[cursor..cursor + next_rel];
        cursor += next_rel + delim_bytes.len();

        if part.ends_with(b"\r\n") {
            part = &part[..part.len() - 2];
        } else if part.ends_with(b"\n") {
            part = &part[..part.len() - 1];
        }

        let (header_bytes, payload_bytes) = if let Some(sep) = find_subslice(part, b"\r\n\r\n") {
            (&part[..sep], &part[sep + 4..])
        } else if let Some(sep) = find_subslice(part, b"\n\n") {
            (&part[..sep], &part[sep + 2..])
        } else {
            return Err(StatusCode::BAD_REQUEST);
        };

        let header_text = std::str::from_utf8(header_bytes).map_err(|_| StatusCode::BAD_REQUEST)?;
        let mut raw_filename: Option<String> = None;
        let mut field_name: Option<String> = None;
        for line in header_text.lines() {
            let trimmed = line.trim();
            if trimmed.len() >= 19
                && trimmed[..19].eq_ignore_ascii_case("content-disposition")
            {
                field_name = extract_header_param(trimmed, "name");
                raw_filename = extract_header_param(trimmed, "filename");
            }
        }

        if let Some(fname) = raw_filename {
            let sanitized = sanitize_multipart_filename(&fname)?;
            files.push(ParsedMultipartFile {
                filename: sanitized,
                data: payload_bytes.to_vec(),
            });
        } else if matches!(field_name.as_deref(), Some("files") | Some("file")) {
            return Err(StatusCode::BAD_REQUEST);
        }
    }

    if files.is_empty() {
        return Err(StatusCode::BAD_REQUEST);
    }
    Ok(files)
}

fn write_jailed_upload_file(
    workspace_root: Option<&Path>,
    rel_path: &str,
    bytes_to_write: &[u8],
) -> std::result::Result<RemoteFileUploadEntry, StatusCode> {
    let (canonical_root, target_file) =
        resolve_jailed_workspace_path(workspace_root, rel_path, false, false)?;

    if let Some(parent) = target_file.parent() {
        std::fs::create_dir_all(parent).map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;
        // Re-verify parent canonicalization after creation.
        let canonical_parent =
            std::fs::canonicalize(parent).map_err(|_| StatusCode::FORBIDDEN)?;
        if !canonical_parent.starts_with(&canonical_root) {
            return Err(StatusCode::FORBIDDEN);
        }
    }

    std::fs::write(&target_file, bytes_to_write).map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;
    let stored_rel = target_file
        .strip_prefix(&canonical_root)
        .unwrap_or(&target_file)
        .to_string_lossy()
        .replace('\\', "/");

    Ok(RemoteFileUploadEntry {
        path: stored_rel,
        size: bytes_to_write.len(),
    })
}

async fn remote_files_upload_handler(
    headers: HeaderMap,
    Query(query): Query<HashMap<String, String>>,
    State(state): State<GatewayAppState>,
    body: axum::body::Bytes,
) -> std::result::Result<Json<RemoteFileUploadResponse>, StatusCode> {
    check_bearer_auth(&headers, &state.auth_token)?;

    let content_type = headers
        .get(header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .unwrap_or("");

    if let Some(boundary) = extract_multipart_boundary(content_type) {
        let base_dir = query
            .get("dir")
            .map(String::as_str)
            .map(str::trim)
            .filter(|d| !d.is_empty() && *d != ".");
        let parsed_files = parse_multipart_files(&body, &boundary)?;
        let mut entries = Vec::with_capacity(parsed_files.len());
        let mut total_size = 0usize;

        for file in parsed_files {
            let rel_path = match base_dir {
                Some(dir) => format!("{}/{}", dir.trim_end_matches('/'), file.filename),
                None => file.filename,
            };
            let entry = write_jailed_upload_file(
                state.workspace_root.as_deref(),
                &rel_path,
                &file.data,
            )?;
            total_size += entry.size;
            entries.push(entry);
        }

        let paths: Vec<String> = entries.iter().map(|e| e.path.clone()).collect();
        let primary_path = paths.first().cloned().unwrap_or_default();
        return Ok(Json(RemoteFileUploadResponse {
            ok: true,
            path: primary_path,
            size: total_size,
            paths,
            files: entries,
        }));
    }

    let (rel_path, bytes_to_write): (String, Vec<u8>) =
        if content_type.to_ascii_lowercase().starts_with("application/json") {
            let parsed: JsonUploadBody =
                serde_json::from_slice(&body).map_err(|_| StatusCode::BAD_REQUEST)?;
            let data = if let Some(b64) = parsed.content_base64 {
                BASE64_STD
                    .decode(b64.trim())
                    .or_else(|_| URL_SAFE_NO_PAD.decode(b64.trim()))
                    .map_err(|_| StatusCode::BAD_REQUEST)?
            } else if let Some(text) = parsed.content {
                text.into_bytes()
            } else {
                return Err(StatusCode::BAD_REQUEST);
            };
            (parsed.path, data)
        } else {
            let path = query
                .get("path")
                .cloned()
                .or_else(|| {
                    headers
                        .get("x-oorty-file-path")
                        .and_then(|v| v.to_str().ok())
                        .map(str::to_string)
                })
                .unwrap_or_default();
            (path, body.to_vec())
        };

    let entry = write_jailed_upload_file(
        state.workspace_root.as_deref(),
        &rel_path,
        &bytes_to_write,
    )?;

    Ok(Json(RemoteFileUploadResponse {
        ok: true,
        path: entry.path.clone(),
        size: entry.size,
        paths: vec![entry.path.clone()],
        files: vec![entry],
    }))
}

async fn pairing_exchange_handler(
    State(state): State<GatewayAppState>,
    Json(req): Json<PairingExchangeRequest>,
) -> std::result::Result<Json<PairingExchangeResponse>, StatusCode> {
    if req.client_device_id.trim().is_empty() || req.client_nonce.trim().is_empty() {
        return Err(StatusCode::BAD_REQUEST);
    }

    let secret_ok = req
        .secret
        .as_deref()
        .map(|s| constant_time_eq(s.as_bytes(), state.pairing_secret.as_bytes()))
        .unwrap_or(false);

    if !secret_ok {
        {
            let limiter = state.pairing_limiter.lock().unwrap();
            if limiter.code_locked {
                return Err(StatusCode::TOO_MANY_REQUESTS);
            }
        }

        let code_ok = req
            .pairing_code
            .as_deref()
            .map(|c| constant_time_eq(c.as_bytes(), state.pairing_code.as_bytes()))
            .unwrap_or(false);

        if !code_ok {
            let mut limiter = state.pairing_limiter.lock().unwrap();
            limiter.failed_code_attempts += 1;
            if limiter.failed_code_attempts >= MAX_PAIRING_CODE_FAILURES {
                limiter.code_locked = true;
            }
            return Err(StatusCode::UNAUTHORIZED);
        }

        let mut limiter = state.pairing_limiter.lock().unwrap();
        limiter.failed_code_attempts = 0;
    }

    let encrypted_aif_device_key = if req.include_aif_device_key {
        let store = match &state.aif_home_dir {
            Some(home) => AifStore::with_home_dir(home.clone()),
            None => AifStore::new(),
        };
        let master_key = store
            .resolve_device_master_key(None, None)
            .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;
        Some(encrypt_aif_device_key_payload(
            &state.pairing_secret,
            &master_key,
            &req.client_device_id,
            &req.client_nonce,
        ))
    } else {
        None
    };

    Ok(Json(PairingExchangeResponse {
        paired: true,
        pairing_fingerprint: pairing_fingerprint(&state.pairing_secret),
        aif_device_key_included: encrypted_aif_device_key.is_some(),
        encrypted_aif_device_key,
        auth_token: Some(state.auth_token.clone()),
    }))
}

async fn serve_static_dist_handler(
    headers: HeaderMap,
    uri: axum::http::Uri,
    State(state): State<GatewayAppState>,
) -> Response {
    let raw_path = uri.path();
    if raw_path.starts_with("/api/") || raw_path == "/api" {
        return StatusCode::NOT_FOUND.into_response();
    }

    let Some(dist_dir) = state.dist_dir.as_deref() else {
        return StatusCode::NOT_FOUND.into_response();
    };
    let Ok(canonical_dist) = std::fs::canonicalize(dist_dir) else {
        return StatusCode::NOT_FOUND.into_response();
    };

    let trimmed = raw_path.trim_start_matches('/');
    if trimmed.contains('\0') || trimmed.contains('\\') {
        return StatusCode::FORBIDDEN.into_response();
    }

    let mut clean_rel = PathBuf::new();
    for comp in Path::new(trimmed).components() {
        match comp {
            Component::Normal(part) => clean_rel.push(part),
            Component::CurDir => {}
            Component::ParentDir | Component::RootDir | Component::Prefix(_) => {
                return StatusCode::FORBIDDEN.into_response();
            }
        }
    }

    let is_assets_request = trimmed == "assets" || trimmed.starts_with("assets/");
    let candidate = if clean_rel.as_os_str().is_empty() {
        canonical_dist.join("index.html")
    } else {
        canonical_dist.join(&clean_rel)
    };

    let target_file = match std::fs::canonicalize(&candidate) {
        Ok(p) if p.is_file() => {
            if !p.starts_with(&canonical_dist) {
                return StatusCode::FORBIDDEN.into_response();
            }
            p
        }
        _ => {
            if is_assets_request {
                return StatusCode::NOT_FOUND.into_response();
            }
            let index_path = canonical_dist.join("index.html");
            match std::fs::canonicalize(&index_path) {
                Ok(p) if p.is_file() && p.starts_with(&canonical_dist) => p,
                _ => return StatusCode::NOT_FOUND.into_response(),
            }
        }
    };

    let Ok(bytes) = std::fs::read(&target_file) else {
        return StatusCode::INTERNAL_SERVER_ERROR.into_response();
    };
    let digest = Sha256::digest(&bytes);
    let etag = format!("\"{}\"", &hex::encode(digest)[..32]);

    let rel_served = target_file
        .strip_prefix(&canonical_dist)
        .unwrap_or(&target_file)
        .to_string_lossy()
        .replace('\\', "/");
    let cache_control = if rel_served.starts_with("assets/") {
        "public, max-age=31536000, immutable"
    } else {
        "no-cache"
    };

    if let Some(if_none_match) = headers
        .get(header::IF_NONE_MATCH)
        .and_then(|v| v.to_str().ok())
    {
        let matched = if_none_match
            .split(',')
            .map(|item| item.trim().trim_start_matches("W/"))
            .any(|item| item == etag || item == "*");
        if matched {
            return Response::builder()
                .status(StatusCode::NOT_MODIFIED)
                .header(header::ETAG, etag)
                .header(header::CACHE_CONTROL, cache_control)
                .body(Body::empty())
                .unwrap_or_else(|_| StatusCode::NOT_MODIFIED.into_response());
        }
    }

    let mime = guess_mime_type(&target_file);
    let mut resp = Response::builder()
        .status(StatusCode::OK)
        .header(header::CONTENT_TYPE, mime)
        .header(header::ETAG, etag)
        .header(header::CACHE_CONTROL, cache_control)
        .body(Body::from(bytes))
        .unwrap_or_else(|_| StatusCode::INTERNAL_SERVER_ERROR.into_response());
    resp.headers_mut().insert(
        header::X_CONTENT_TYPE_OPTIONS,
        HeaderValue::from_static("nosniff"),
    );
    resp
}

fn guess_mime_type(path: &Path) -> &'static str {
    match path
        .extension()
        .and_then(|ext| ext.to_str())
        .map(|s| s.to_ascii_lowercase())
        .as_deref()
    {
        Some("html") | Some("htm") => "text/html; charset=utf-8",
        Some("js") | Some("mjs") => "application/javascript; charset=utf-8",
        Some("css") => "text/css; charset=utf-8",
        Some("json") => "application/json; charset=utf-8",
        Some("svg") => "image/svg+xml",
        Some("png") => "image/png",
        Some("jpg") | Some("jpeg") => "image/jpeg",
        Some("webp") => "image/webp",
        Some("woff2") => "font/woff2",
        Some("woff") => "font/woff",
        Some("wasm") => "application/wasm",
        Some("txt") | Some("md") => "text/plain; charset=utf-8",
        _ => "application/octet-stream",
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::runtime::RuntimeManager;
    use axum::http::header::{CACHE_CONTROL, ETAG, IF_NONE_MATCH};

    fn temp_dir(prefix: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("{prefix}-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[tokio::test]
    async fn gateway_rejects_path_traversal_and_symlink_escapes_with_403() {
        let root = temp_dir("oorty-gateway-jail");
        let workspace = root.join("workspace");
        let outside = root.join("outside");
        std::fs::create_dir_all(&workspace).unwrap();
        std::fs::create_dir_all(&outside).unwrap();
        std::fs::write(workspace.join("hello.txt"), b"inside").unwrap();
        std::fs::write(outside.join("secret.txt"), b"outside-secret").unwrap();

        #[cfg(unix)]
        {
            std::os::unix::fs::symlink(
                outside.join("secret.txt"),
                workspace.join("escape_file.txt"),
            )
            .unwrap();
            std::os::unix::fs::symlink(&outside, workspace.join("escape_dir")).unwrap();
        }

        let gw = LANSyncService::new();
        let status = gw
            .start_gateway(RemoteGatewayConfig {
                port: Some(0),
                workspace_root: Some(workspace.clone()),
                ..Default::default()
            })
            .await
            .expect("gateway should start");
        let auth_token = status
            .auth_token
            .clone()
            .expect("gateway must auto-generate auth_token");
        assert!(auth_token.len() >= 32);

        let client = reqwest::Client::new();
        let base = format!("http://127.0.0.1:{}", status.port);

        // Unauthenticated API access must fail with 401
        let unauth_list = client
            .get(format!("{base}/api/remote/files/list"))
            .send()
            .await
            .unwrap();
        assert_eq!(unauth_list.status(), StatusCode::UNAUTHORIZED);

        // Allowed download & list inside workspace
        let ok_dl = client
            .get(format!("{base}/api/remote/files/download?path=hello.txt"))
            .bearer_auth(&auth_token)
            .send()
            .await
            .unwrap();
        assert_eq!(ok_dl.status(), StatusCode::OK);
        assert_eq!(ok_dl.bytes().await.unwrap().as_ref(), b"inside");

        // ParentDir traversal -> 403
        let trav_dl = client
            .get(format!(
                "{base}/api/remote/files/download?path=../outside/secret.txt"
            ))
            .bearer_auth(&auth_token)
            .send()
            .await
            .unwrap();
        assert_eq!(trav_dl.status(), StatusCode::FORBIDDEN);

        let trav_list = client
            .get(format!("{base}/api/remote/files/list?path=.."))
            .bearer_auth(&auth_token)
            .send()
            .await
            .unwrap();
        assert_eq!(trav_list.status(), StatusCode::FORBIDDEN);

        let trav_upload = client
            .post(format!(
                "{base}/api/remote/files/upload?path=../outside/pwned.txt"
            ))
            .bearer_auth(&auth_token)
            .body("bad")
            .send()
            .await
            .unwrap();
        assert_eq!(trav_upload.status(), StatusCode::FORBIDDEN);
        assert!(!outside.join("pwned.txt").exists());

        #[cfg(unix)]
        {
            let symlink_dl = client
                .get(format!(
                    "{base}/api/remote/files/download?path=escape_file.txt"
                ))
                .bearer_auth(&auth_token)
                .send()
                .await
                .unwrap();
            assert_eq!(symlink_dl.status(), StatusCode::FORBIDDEN);

            let symlink_upload = client
                .post(format!(
                    "{base}/api/remote/files/upload?path=escape_dir/new_outside.txt"
                ))
                .bearer_auth(&auth_token)
                .body("bad")
                .send()
                .await
                .unwrap();
            assert_eq!(symlink_upload.status(), StatusCode::FORBIDDEN);
            assert!(!outside.join("new_outside.txt").exists());
        }

        // Valid upload inside workspace succeeds
        let ok_upload = client
            .post(format!("{base}/api/remote/files/upload?path=sub/note.txt"))
            .bearer_auth(&auth_token)
            .body("uploaded-content")
            .send()
            .await
            .unwrap();
        assert_eq!(ok_upload.status(), StatusCode::OK);
        assert_eq!(
            std::fs::read(workspace.join("sub/note.txt")).unwrap(),
            b"uploaded-content"
        );

        let _ = gw.stop();
        let _ = std::fs::remove_dir_all(&root);
    }

    #[tokio::test]
    async fn gateway_supports_multipart_upload_with_sanitized_filenames_and_jailed_dir() {
        let root = temp_dir("oorty-gateway-multipart");
        let workspace = root.join("workspace");
        std::fs::create_dir_all(&workspace).unwrap();

        let gw = LANSyncService::new();
        let status = gw
            .start_gateway(RemoteGatewayConfig {
                port: Some(0),
                workspace_root: Some(workspace.clone()),
                ..Default::default()
            })
            .await
            .expect("gateway should start");
        let auth_token = status.auth_token.clone().unwrap();
        let client = reqwest::Client::new();
        let base = format!("http://127.0.0.1:{}", status.port);

        let boundary = "----oortyTestBoundary123";
        let multipart_body = format!(
            "--{boundary}\r\n\
             Content-Disposition: form-data; name=\"files\"; filename=\"/tmp/fakepath/photo.bin\"\r\n\
             Content-Type: application/octet-stream\r\n\r\n\
             PNGDATA\r\n\
             --{boundary}\r\n\
             Content-Disposition: form-data; name=\"files\"; filename=\"C:\\\\Users\\\\a\\\\notes.txt\"\r\n\
             Content-Type: text/plain\r\n\r\n\
             hello multipart\r\n\
             --{boundary}--\r\n"
        );

        let resp = client
            .post(format!("{base}/api/remote/files/upload?dir=inbox"))
            .bearer_auth(&auth_token)
            .header(
                header::CONTENT_TYPE,
                format!("multipart/form-data; boundary={boundary}"),
            )
            .body(multipart_body)
            .send()
            .await
            .unwrap();
        assert_eq!(resp.status(), StatusCode::OK);
        let json: RemoteFileUploadResponse = resp.json().await.unwrap();
        assert!(json.ok);
        assert_eq!(json.paths, vec!["inbox/photo.bin", "inbox/notes.txt"]);
        assert_eq!(std::fs::read(workspace.join("inbox/photo.bin")).unwrap(), b"PNGDATA");
        assert_eq!(
            std::fs::read(workspace.join("inbox/notes.txt")).unwrap(),
            b"hello multipart"
        );

        // Traversal filename in multipart is rejected with 403
        let bad_multipart = format!(
            "--{boundary}\r\n\
             Content-Disposition: form-data; name=\"files\"; filename=\"../../evil.txt\"\r\n\
             Content-Type: text/plain\r\n\r\n\
             bad\r\n\
             --{boundary}--\r\n"
        );
        let bad_resp = client
            .post(format!("{base}/api/remote/files/upload"))
            .bearer_auth(&auth_token)
            .header(
                header::CONTENT_TYPE,
                format!("multipart/form-data; boundary={boundary}"),
            )
            .body(bad_multipart)
            .send()
            .await
            .unwrap();
        assert_eq!(bad_resp.status(), StatusCode::FORBIDDEN);
        assert!(!root.join("evil.txt").exists());

        let _ = gw.stop();
        let _ = std::fs::remove_dir_all(&root);
    }

    #[tokio::test]
    async fn gateway_enforces_ws_auth_origin_cors_and_pairing_rate_limit() {
        use tokio_tungstenite::tungstenite::client::IntoClientRequest;

        let gw = LANSyncService::new();
        let status = gw
            .start_gateway(RemoteGatewayConfig {
                port: Some(0),
                pairing_secret: Some("unit-test-pairing-secret-32bytes!".to_string()),
                ..Default::default()
            })
            .await
            .expect("gateway should start");
        let auth_token = status.auth_token.clone().unwrap();
        let pairing_secret = status.pairing_secret.clone().unwrap();
        let client = reqwest::Client::new();
        let base = format!("http://127.0.0.1:{}", status.port);
        let ws_url = format!("ws://127.0.0.1:{}/ws", status.port);

        // 1. Restricted CORS: loopback/tauri allowed, untrusted origin not echoed
        let ok_cors = client
            .get(format!("{base}/health"))
            .header(header::ORIGIN, "tauri://localhost")
            .send()
            .await
            .unwrap();
        assert_eq!(
            ok_cors
                .headers()
                .get(header::ACCESS_CONTROL_ALLOW_ORIGIN)
                .and_then(|v| v.to_str().ok()),
            Some("tauri://localhost")
        );
        let evil_cors = client
            .get(format!("{base}/health"))
            .header(header::ORIGIN, "https://evil.example")
            .send()
            .await
            .unwrap();
        assert!(evil_cors
            .headers()
            .get(header::ACCESS_CONTROL_ALLOW_ORIGIN)
            .is_none());

        // 2. Unauthenticated /ws -> 401
        let unauth_ws = tokio_tungstenite::connect_async(&ws_url).await;
        match unauth_ws {
            Err(tokio_tungstenite::tungstenite::Error::Http(resp)) => {
                assert_eq!(resp.status(), StatusCode::UNAUTHORIZED);
            }
            other => panic!("expected 401 on unauthenticated /ws, got {:?}", other),
        }

        // 3. Untrusted browser Origin on /ws -> 403 even with valid token
        let mut bad_origin_req = ws_url.as_str().into_client_request().unwrap();
        bad_origin_req.headers_mut().insert(
            header::AUTHORIZATION,
            format!("Bearer {auth_token}").parse().unwrap(),
        );
        bad_origin_req
            .headers_mut()
            .insert(header::ORIGIN, "https://evil.example".parse().unwrap());
        match tokio_tungstenite::connect_async(bad_origin_req).await {
            Err(tokio_tungstenite::tungstenite::Error::Http(resp)) => {
                assert_eq!(resp.status(), StatusCode::FORBIDDEN);
            }
            other => panic!("expected 403 on untrusted Origin, got {:?}", other),
        }

        // 4. Native client (no Origin) with Authorization: Bearer succeeds
        let mut bearer_req = ws_url.as_str().into_client_request().unwrap();
        bearer_req.headers_mut().insert(
            header::AUTHORIZATION,
            format!("Bearer {auth_token}").parse().unwrap(),
        );
        let (mut ws_stream, _) = tokio_tungstenite::connect_async(bearer_req)
            .await
            .expect("authenticated native WS should connect");
        ws_stream
            .send(TungsteniteMessage::Text("ping-auth".into()))
            .await
            .unwrap();
        let echoed = ws_stream.next().await.unwrap().unwrap();
        assert_eq!(echoed.to_text().unwrap(), "ping-auth");
        let _ = ws_stream.close(None).await;

        // 5. Loopback Origin + ?token= succeeds
        let mut query_req = format!("{ws_url}?token={auth_token}")
            .into_client_request()
            .unwrap();
        query_req.headers_mut().insert(
            header::ORIGIN,
            format!("http://127.0.0.1:{}", status.port).parse().unwrap(),
        );
        let (mut query_ws, _) = tokio_tungstenite::connect_async(query_req)
            .await
            .expect("query token WS should connect");
        let _ = query_ws.close(None).await;

        // 6. Pairing exchange rate-limits after 5 failed 6-digit code attempts -> 429, secret still works
        for attempt in 0..MAX_PAIRING_CODE_FAILURES {
            let r = client
                .post(format!("{base}/api/remote/pairing/exchange"))
                .json(&serde_json::json!({
                    "pairingCode": "000000",
                    "clientDeviceId": "attacker",
                    "clientNonce": format!("n-{attempt}")
                }))
                .send()
                .await
                .unwrap();
            assert_eq!(r.status(), StatusCode::UNAUTHORIZED);
        }
        let locked_resp = client
            .post(format!("{base}/api/remote/pairing/exchange"))
            .json(&serde_json::json!({
                "pairingCode": status.pairing_code.clone().unwrap(),
                "clientDeviceId": "attacker",
                "clientNonce": "n-locked"
            }))
            .send()
            .await
            .unwrap();
        assert_eq!(locked_resp.status(), StatusCode::TOO_MANY_REQUESTS);

        // 256-bit pairing_secret still succeeds even while 6-digit code is locked out
        let secret_resp = client
            .post(format!("{base}/api/remote/pairing/exchange"))
            .json(&serde_json::json!({
                "secret": pairing_secret,
                "clientDeviceId": "trusted-phone",
                "clientNonce": "n-secret"
            }))
            .send()
            .await
            .unwrap();
        assert_eq!(secret_resp.status(), StatusCode::OK);

        let _ = gw.stop();
    }

    #[tokio::test]
    async fn tunnel_user_sync_relay_roundtrips_http_and_ws_through_authenticated_gateway() {
        use tokio::sync::mpsc;

        #[derive(Clone, Default)]
        struct TestRelayHub {
            host_tx: Arc<Mutex<Option<mpsc::UnboundedSender<AxumWsMessage>>>>,
            client_tx: Arc<Mutex<Option<mpsc::UnboundedSender<AxumWsMessage>>>>,
        }

        async fn relay_handler(
            ws: WebSocketUpgrade,
            Query(q): Query<HashMap<String, String>>,
            State(hub): State<TestRelayHub>,
        ) -> impl IntoResponse {
            let role = q.get("role").cloned().unwrap_or_default();
            ws.on_upgrade(move |socket| async move {
                let (mut ws_tx, mut ws_rx) = socket.split();
                let (tx, mut rx) = mpsc::unbounded_channel::<AxumWsMessage>();
                if role == "host" {
                    *hub.host_tx.lock().unwrap() = Some(tx);
                } else {
                    *hub.client_tx.lock().unwrap() = Some(tx);
                }
                let writer = tokio::spawn(async move {
                    while let Some(msg) = rx.recv().await {
                        if ws_tx.send(msg).await.is_err() {
                            break;
                        }
                    }
                });
                while let Some(Ok(msg)) = ws_rx.next().await {
                    if matches!(msg, AxumWsMessage::Close(_)) {
                        break;
                    }
                    let target = if role == "host" {
                        hub.client_tx.lock().unwrap().clone()
                    } else {
                        hub.host_tx.lock().unwrap().clone()
                    };
                    if let Some(peer) = target {
                        let _ = peer.send(msg);
                    }
                }
                writer.abort();
            })
        }

        let hub = TestRelayHub::default();
        let relay_app = Router::new()
            .route(OORTY_SYNC_RELAY_PATH, get(relay_handler))
            .with_state(hub);
        let relay_listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let relay_port = relay_listener.local_addr().unwrap().port();
        let relay_task = tokio::spawn(async move {
            let _ = axum::serve(relay_listener, relay_app).await;
        });

        let root = temp_dir("oorty-tunnel-roundtrip");
        let workspace = root.join("workspace");
        std::fs::create_dir_all(&workspace).unwrap();
        let large_payload: Vec<u8> = (0..(400 * 1024 + 123)).map(|i| (i % 251) as u8).collect();
        std::fs::write(workspace.join("large.bin"), &large_payload).unwrap();

        let gw = LANSyncService::new();
        let gw_status = gw
            .start_gateway(RemoteGatewayConfig {
                port: Some(0),
                workspace_root: Some(workspace),
                ..Default::default()
            })
            .await
            .unwrap();
        let auth_token = gw_status.auth_token.clone().unwrap();

        // Confirm unauthenticated /ws fails 401 directly
        let direct_unauth =
            tokio_tungstenite::connect_async(format!("ws://127.0.0.1:{}/ws", gw_status.port)).await;
        assert!(matches!(
            direct_unauth,
            Err(tokio_tungstenite::tungstenite::Error::Http(r)) if r.status() == StatusCode::UNAUTHORIZED
        ));

        let room = "room_roundtrip_0123456789";
        let relay_token = "token_roundtrip_0123456789abcdef0123456789";
        let relay_base = format!("ws://127.0.0.1:{relay_port}{OORTY_SYNC_RELAY_PATH}");
        let client_url = build_user_relay_ws_url(&relay_base, "client", room, relay_token).unwrap();

        let supervisor = TunnelSupervisor::with_runtime_manager(Arc::new(RuntimeManager::with_root(&root)));
        supervisor
            .start(TunnelStartRequest {
                mode: TunnelTransportMode::UserSyncRelay,
                local_port: gw_status.port,
                quick_provider: None,
                bore_server: None,
                user_relay_url: Some(relay_base),
                relay_room_id: Some(room.to_string()),
                relay_token: Some(relay_token.to_string()),
                lan_host: None,
                pairing_secret: None,
                gateway_auth_token: Some(auth_token.clone()),
            })
            .await
            .unwrap();

        let (client_ws, _) = tokio_tungstenite::connect_async(&client_url).await.unwrap();
        let (mut client_tx, mut client_rx) = client_ws.split();
        tokio::time::sleep(std::time::Duration::from_millis(100)).await;

        // Send authenticated http-request TunnelChunkFrame for >256 KB file
        let mut req_meta = serde_json::Map::new();
        req_meta.insert("method".into(), serde_json::json!("GET"));
        req_meta.insert(
            "path".into(),
            serde_json::json!("/api/remote/files/download?path=large.bin"),
        );
        req_meta.insert(
            "headers".into(),
            serde_json::json!({ "Authorization": format!("Bearer {auth_token}") }),
        );
        let req_frames = chunk_tunnel_payload(
            "http-stream-1",
            Some(TunnelFrameKind::HttpRequest),
            &[],
            Some(req_meta),
            DEFAULT_TUNNEL_CHUNK_BYTES,
        )
        .unwrap();
        for f in req_frames {
            client_tx
                .send(TungsteniteMessage::Text(serde_json::to_string(&f).unwrap().into()))
                .await
                .unwrap();
        }

        let mut reassembler = TunnelFrameReassembler::new();
        let mut response_chunks = 0usize;
        let assembled_http = tokio::time::timeout(std::time::Duration::from_secs(5), async {
            while let Some(Ok(TungsteniteMessage::Text(txt))) = client_rx.next().await {
                let Ok(TunnelFrame::Chunk(chunk)) = parse_tunnel_frame(txt.as_str()) else {
                    continue;
                };
                if chunk.stream_id != "http-stream-1" {
                    continue;
                }
                assert!(chunk.byte_length <= MAX_TUNNEL_CHUNK_BYTES);
                response_chunks += 1;
                if let TunnelReassemblyStep::Complete(done) = reassembler.push(chunk).unwrap() {
                    return done;
                }
            }
            panic!("relay stream closed before http-response completed");
        })
        .await
        .unwrap();

        assert_eq!(assembled_http.kind, Some(TunnelFrameKind::HttpResponse));
        assert!(response_chunks >= 2);
        assert_eq!(
            assembled_http
                .meta
                .as_ref()
                .and_then(|m| m.get("statusCode"))
                .and_then(|v| v.as_u64()),
            Some(200)
        );
        assert_eq!(assembled_http.payload, large_payload);

        // Verify ws-open -> ws-frame -> ws-close bridges through /ws with Bearer auth_token
        let mut ws_open_meta = serde_json::Map::new();
        ws_open_meta.insert("path".into(), serde_json::json!("/ws"));
        let open_frame = &chunk_tunnel_payload(
            "ws-stream-1",
            Some(TunnelFrameKind::WsOpen),
            &[],
            Some(ws_open_meta),
            DEFAULT_TUNNEL_CHUNK_BYTES,
        )
        .unwrap()[0];
        client_tx
            .send(TungsteniteMessage::Text(
                serde_json::to_string(open_frame).unwrap().into(),
            ))
            .await
            .unwrap();

        let ws_msg_frame = &chunk_tunnel_payload(
            "ws-stream-1",
            Some(TunnelFrameKind::WsFrame),
            b"hello-via-relay",
            None,
            DEFAULT_TUNNEL_CHUNK_BYTES,
        )
        .unwrap()[0];
        client_tx
            .send(TungsteniteMessage::Text(
                serde_json::to_string(ws_msg_frame).unwrap().into(),
            ))
            .await
            .unwrap();

        let echoed_ws = tokio::time::timeout(std::time::Duration::from_secs(5), async {
            while let Some(Ok(TungsteniteMessage::Text(txt))) = client_rx.next().await {
                let Ok(TunnelFrame::Chunk(chunk)) = parse_tunnel_frame(txt.as_str()) else {
                    continue;
                };
                if chunk.stream_id == "ws-stream-1"
                    && chunk.kind == Some(TunnelFrameKind::WsFrame)
                {
                    if let TunnelReassemblyStep::Complete(done) = reassembler.push(chunk).unwrap() {
                        return done;
                    }
                }
            }
            panic!("missing echoed ws-frame");
        })
        .await
        .unwrap();
        assert_eq!(echoed_ws.payload, b"hello-via-relay");

        let close_frame = &chunk_tunnel_payload(
            "ws-stream-1",
            Some(TunnelFrameKind::WsClose),
            &[],
            None,
            DEFAULT_TUNNEL_CHUNK_BYTES,
        )
        .unwrap()[0];
        let _ = client_tx
            .send(TungsteniteMessage::Text(
                serde_json::to_string(close_frame).unwrap().into(),
            ))
            .await;

        supervisor.stop();
        let _ = gw.stop();
        relay_task.abort();
        let _ = std::fs::remove_dir_all(&root);
    }

    #[tokio::test]
    async fn gateway_serves_static_dist_with_etag_and_immutable_assets() {
        let root = temp_dir("oorty-gateway-dist");
        let dist = root.join("dist");
        let assets = dist.join("assets");
        std::fs::create_dir_all(&assets).unwrap();
        std::fs::write(dist.join("index.html"), b"<html><body>Oorty</body></html>").unwrap();
        std::fs::write(assets.join("app-123.js"), b"console.log('oorty');").unwrap();

        let gw = LANSyncService::new();
        let status = gw
            .start_gateway(RemoteGatewayConfig {
                port: Some(0),
                dist_dir: Some(dist),
                ..Default::default()
            })
            .await
            .expect("gateway should start");

        let client = reqwest::Client::new();
        let base = format!("http://127.0.0.1:{}", status.port);

        let asset_resp = client
            .get(format!("{base}/assets/app-123.js"))
            .send()
            .await
            .unwrap();
        assert_eq!(asset_resp.status(), StatusCode::OK);
        assert_eq!(
            asset_resp
                .headers()
                .get(CACHE_CONTROL)
                .and_then(|v| v.to_str().ok()),
            Some("public, max-age=31536000, immutable")
        );
        let etag = asset_resp
            .headers()
            .get(ETAG)
            .and_then(|v| v.to_str().ok())
            .expect("asset must have ETag")
            .to_string();

        // Conditional request returns 304 Not Modified
        let not_mod = client
            .get(format!("{base}/assets/app-123.js"))
            .header(IF_NONE_MATCH, etag)
            .send()
            .await
            .unwrap();
        assert_eq!(not_mod.status(), StatusCode::NOT_MODIFIED);

        // Missing asset returns 404 (not SPA fallback)
        let missing_asset = client
            .get(format!("{base}/assets/does-not-exist.js"))
            .send()
            .await
            .unwrap();
        assert_eq!(missing_asset.status(), StatusCode::NOT_FOUND);

        // SPA fallback returns index.html with no-cache + ETag
        let spa_resp = client.get(format!("{base}/chat/abc")).send().await.unwrap();
        assert_eq!(spa_resp.status(), StatusCode::OK);
        assert_eq!(
            spa_resp
                .headers()
                .get(CACHE_CONTROL)
                .and_then(|v| v.to_str().ok()),
            Some("no-cache")
        );
        assert!(spa_resp.headers().get(ETAG).is_some());
        assert_eq!(
            spa_resp.text().await.unwrap(),
            "<html><body>Oorty</body></html>"
        );

        let _ = gw.stop();
        let _ = std::fs::remove_dir_all(&root);
    }

    #[tokio::test]
    async fn gateway_pairing_exchange_gates_aif_device_key_by_consent() {
        let root = temp_dir("oorty-gateway-aif-consent");
        let aif_dir = root.join(".oorty").join("aif");
        std::fs::create_dir_all(&aif_dir).unwrap();
        let master_key = [0x42u8; 32];
        std::fs::write(aif_dir.join("aif_device.key"), master_key).unwrap();

        let gw = LANSyncService::new();
        let status = gw
            .start_gateway(RemoteGatewayConfig {
                port: Some(0),
                aif_home_dir: Some(root.clone()),
                pairing_secret: Some("unit-test-pairing-secret-32bytes!".to_string()),
                ..Default::default()
            })
            .await
            .expect("gateway should start");

        let client = reqwest::Client::new();
        let base = format!("http://127.0.0.1:{}", status.port);
        let pairing_secret = status.pairing_secret.clone().unwrap();

        // Default (include_aif_device_key omitted -> false): key MUST NOT be exported.
        let no_consent_resp: PairingExchangeResponse = client
            .post(format!("{base}/api/remote/pairing/exchange"))
            .json(&serde_json::json!({
                "secret": pairing_secret,
                "clientDeviceId": "android-1",
                "clientNonce": "nonce-1"
            }))
            .send()
            .await
            .unwrap()
            .json()
            .await
            .unwrap();
        assert!(no_consent_resp.paired);
        assert!(!no_consent_resp.aif_device_key_included);
        assert!(no_consent_resp.encrypted_aif_device_key.is_none());

        // With consent (include_aif_device_key: true): encrypted key is returned & decrypts cleanly.
        let consent_resp: PairingExchangeResponse = client
            .post(format!("{base}/api/remote/pairing/exchange"))
            .json(&serde_json::json!({
                "secret": pairing_secret,
                "clientDeviceId": "android-1",
                "clientNonce": "nonce-2",
                "includeAifDeviceKey": true
            }))
            .send()
            .await
            .unwrap()
            .json()
            .await
            .unwrap();
        assert!(consent_resp.paired);
        assert!(consent_resp.aif_device_key_included);
        let encrypted = consent_resp.encrypted_aif_device_key.expect("encrypted key");
        let decrypted = decrypt_aif_device_key_payload(
            &pairing_secret,
            &encrypted,
            "android-1",
            "nonce-2",
        )
        .expect("decrypt must succeed with matching secret");
        assert_eq!(decrypted, master_key);

        // Wrong secret must fail MAC check
        let wrong = decrypt_aif_device_key_payload(
            "wrong-secret",
            &encrypted,
            "android-1",
            "nonce-2",
        );
        assert!(wrong.is_err());

        let _ = gw.stop();
        let _ = std::fs::remove_dir_all(&root);
    }

    #[tokio::test]
    async fn tunnel_supervisor_supports_self_hosted_modes_and_rejects_sednium_relay() {
        let root = temp_dir("oorty-tunnel-supervisor");
        let runtime_manager = Arc::new(RuntimeManager::with_root(&root));
        let supervisor = TunnelSupervisor::with_runtime_manager(runtime_manager);

        // Rejects Sednium-hosted relay URL
        let rejected = supervisor
            .start(TunnelStartRequest {
                mode: TunnelTransportMode::UserSyncRelay,
                local_port: 3842,
                quick_provider: None,
                bore_server: None,
                user_relay_url: Some("wss://relay.sednium.com/oorty-sync/v1/relay".to_string()),
                relay_room_id: None,
                relay_token: None,
                lan_host: None,
                pairing_secret: None,
                gateway_auth_token: None,
            })
            .await;
        assert!(rejected.is_err());
        assert!(rejected
            .unwrap_err()
            .contains("self-hosted"));

        // Accepts user self-hosted sync-relay URL
        let relay_status = supervisor
            .start(TunnelStartRequest {
                mode: TunnelTransportMode::UserSyncRelay,
                local_port: 3842,
                quick_provider: None,
                bore_server: None,
                user_relay_url: Some("wss://my-relay.example.internal:8787".to_string()),
                relay_room_id: Some("room_0123456789abcdef".to_string()),
                relay_token: Some("token_0123456789abcdef0123456789abcdef".to_string()),
                lan_host: None,
                pairing_secret: None,
                gateway_auth_token: None,
            })
            .await
            .expect("self-hosted UserSyncRelay should succeed");
        assert!(relay_status.active);
        assert_eq!(relay_status.mode, Some(TunnelTransportMode::UserSyncRelay));
        assert_eq!(
            relay_status.public_url.as_deref(),
            Some("wss://my-relay.example.internal:8787/oorty-sync/v1/relay")
        );
        assert!(!relay_status
            .pairing_url
            .as_deref()
            .unwrap_or("")
            .contains("relay.sednium.com"));

        // LanDirect mode
        let lan_status = supervisor
            .start(TunnelStartRequest {
                mode: TunnelTransportMode::LanDirect,
                local_port: 3842,
                quick_provider: None,
                bore_server: None,
                user_relay_url: None,
                relay_room_id: None,
                relay_token: None,
                lan_host: Some("100.64.0.10".to_string()),
                pairing_secret: Some("lan-secret".to_string()),
                gateway_auth_token: None,
            })
            .await
            .expect("LanDirect should succeed");
        assert!(lan_status.active);
        assert_eq!(lan_status.mode, Some(TunnelTransportMode::LanDirect));
        assert_eq!(
            lan_status.public_url.as_deref(),
            Some("http://100.64.0.10:3842")
        );
        assert!(lan_status
            .pairing_url
            .as_deref()
            .unwrap_or("")
            .contains("surface=mobile-remote"));

        let stopped = supervisor.stop();
        assert!(!stopped.active);

        // QuickTunnel URL parsers
        assert_eq!(
            parse_cloudflared_tunnel_url(
                "2026-11-26T00:00:00Z INF |  https://gentle-breeze-1234.trycloudflare.com   |"
            )
            .as_deref(),
            Some("https://gentle-breeze-1234.trycloudflare.com")
        );
        assert_eq!(
            parse_bore_tunnel_url("2026-11-26 INFO bore_cli::client: listening at bore.pub:41234", "bore.pub")
                .as_deref(),
            Some("http://bore.pub:41234")
        );

        let _ = std::fs::remove_dir_all(&root);
    }
}
