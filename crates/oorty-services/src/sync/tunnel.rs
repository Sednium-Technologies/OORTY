use crate::runtime::{RuntimeEngineKind, RuntimeManager};
use base64::{
    engine::general_purpose::{STANDARD as BASE64_STD, URL_SAFE, URL_SAFE_NO_PAD},
    Engine as _,
};
use futures_util::{SinkExt, StreamExt};
use rand::RngCore;
use reqwest::Url;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::collections::HashMap;
use std::process::Stdio;
use std::sync::{Arc, Mutex};
use std::time::Duration;
use tokio::io::{AsyncBufReadExt, BufReader};
use tokio::process::Command;
use tokio::sync::{broadcast, mpsc, oneshot};
use tokio_tungstenite::tungstenite::{
    client::IntoClientRequest,
    http::header::{AUTHORIZATION, COOKIE, ORIGIN, SEC_WEBSOCKET_PROTOCOL},
    Message as TungsteniteMessage,
};

pub const OORTY_SYNC_RELAY_PATH: &str = "/oorty-sync/v1/relay";
pub const OORTY_TUNNEL_FRAME_PROTOCOL: &str = "oorty.tunnel-frame";
pub const OORTY_TUNNEL_FRAME_VERSION: u32 = 1;
pub const MAX_TUNNEL_CHUNK_BYTES: usize = 256 * 1024;
pub const DEFAULT_TUNNEL_CHUNK_BYTES: usize = 180 * 1024;
pub const DEFAULT_WINDOW_FRAMES: usize = 32;
pub const DEFAULT_WINDOW_BYTES: usize = 384 * 1024;
const MAX_CONCURRENT_TUNNEL_STREAMS: usize = 64;
const MAX_TUNNEL_STREAM_BYTES: usize = 64 * 1024 * 1024;
const DISALLOWED_HOSTED_RELAY: &str = "relay.sednium.com";

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum TunnelTransportMode {
    QuickTunnel,
    UserSyncRelay,
    LanDirect,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum QuickTunnelProvider {
    Cloudflared,
    Bore,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum TunnelFrameKind {
    Raw,
    HttpRequest,
    HttpResponse,
    WsOpen,
    WsFrame,
    WsClose,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TunnelChunkFrame {
    pub protocol: String,
    pub version: u32,
    #[serde(rename = "type")]
    pub frame_type: String,
    pub stream_id: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub kind: Option<TunnelFrameKind>,
    pub chunk_index: usize,
    pub chunk_count: usize,
    pub total_bytes: usize,
    pub byte_length: usize,
    pub sha256: String,
    pub encoding: String,
    pub payload: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub meta: Option<serde_json::Map<String, serde_json::Value>>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TunnelAckFrame {
    pub protocol: String,
    pub version: u32,
    #[serde(rename = "type")]
    pub frame_type: String,
    pub stream_id: String,
    pub acked_index: usize,
    pub acked_bytes: usize,
    pub window_frames: usize,
    pub window_bytes: usize,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum TunnelFrame {
    Chunk(TunnelChunkFrame),
    Ack(TunnelAckFrame),
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ReassembledTunnelPayload {
    pub stream_id: String,
    pub kind: Option<TunnelFrameKind>,
    pub payload: Vec<u8>,
    pub sha256: String,
    pub meta: Option<serde_json::Map<String, serde_json::Value>>,
    pub ack: TunnelAckFrame,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum TunnelReassemblyStep {
    Incomplete(TunnelAckFrame),
    Complete(ReassembledTunnelPayload),
}

pub fn parse_tunnel_frame(raw: &str) -> Result<TunnelFrame, String> {
    let val: serde_json::Value =
        serde_json::from_str(raw).map_err(|e| format!("Invalid tunnel JSON: {e}"))?;
    let protocol = val.get("protocol").and_then(|v| v.as_str()).unwrap_or("");
    let version = val.get("version").and_then(|v| v.as_u64()).unwrap_or(0);
    if protocol != OORTY_TUNNEL_FRAME_PROTOCOL || version != u64::from(OORTY_TUNNEL_FRAME_VERSION) {
        return Err("Unsupported tunnel frame protocol or version".to_string());
    }
    let frame_type = val.get("type").and_then(|v| v.as_str()).unwrap_or("");
    match frame_type {
        "tunnel-chunk" => {
            let chunk: TunnelChunkFrame =
                serde_json::from_value(val).map_err(|e| format!("Invalid tunnel-chunk: {e}"))?;
            if chunk.stream_id.trim().is_empty() {
                return Err("tunnel-chunk missing streamId".to_string());
            }
            Ok(TunnelFrame::Chunk(chunk))
        }
        "tunnel-ack" => {
            let ack: TunnelAckFrame =
                serde_json::from_value(val).map_err(|e| format!("Invalid tunnel-ack: {e}"))?;
            if ack.stream_id.trim().is_empty() {
                return Err("tunnel-ack missing streamId".to_string());
            }
            Ok(TunnelFrame::Ack(ack))
        }
        other => Err(format!("Unknown tunnel frame type '{other}'")),
    }
}

pub fn chunk_tunnel_payload(
    stream_id: &str,
    kind: Option<TunnelFrameKind>,
    payload: &[u8],
    meta: Option<serde_json::Map<String, serde_json::Value>>,
    chunk_bytes: usize,
) -> Result<Vec<TunnelChunkFrame>, String> {
    if stream_id.trim().is_empty() {
        return Err("streamId must not be empty".to_string());
    }
    if chunk_bytes == 0 || chunk_bytes > MAX_TUNNEL_CHUNK_BYTES {
        return Err(format!(
            "chunkBytes must be between 1 and {}",
            MAX_TUNNEL_CHUNK_BYTES
        ));
    }

    let sha256 = hex::encode(Sha256::digest(payload));
    let total_bytes = payload.len();
    let chunk_count = if total_bytes == 0 {
        1
    } else {
        total_bytes.div_ceil(chunk_bytes)
    };

    let mut frames = Vec::with_capacity(chunk_count);
    for chunk_index in 0..chunk_count {
        let start = chunk_index * chunk_bytes;
        let end = (start + chunk_bytes).min(total_bytes);
        let slice = &payload[start..end];
        frames.push(TunnelChunkFrame {
            protocol: OORTY_TUNNEL_FRAME_PROTOCOL.to_string(),
            version: OORTY_TUNNEL_FRAME_VERSION,
            frame_type: "tunnel-chunk".to_string(),
            stream_id: stream_id.to_string(),
            kind,
            chunk_index,
            chunk_count,
            total_bytes,
            byte_length: slice.len(),
            sha256: sha256.clone(),
            encoding: "base64url".to_string(),
            payload: URL_SAFE_NO_PAD.encode(slice),
            meta: if chunk_index == 0 { meta.clone() } else { None },
        });
    }
    Ok(frames)
}

struct PendingTunnelStream {
    kind: Option<TunnelFrameKind>,
    chunk_count: usize,
    total_bytes: usize,
    sha256: String,
    received_bytes: usize,
    chunks: HashMap<usize, Vec<u8>>,
    meta: Option<serde_json::Map<String, serde_json::Value>>,
}

pub struct TunnelFrameReassembler {
    streams: HashMap<String, PendingTunnelStream>,
    max_streams: usize,
    max_total_bytes: usize,
    window_frames: usize,
    window_bytes: usize,
}

impl Default for TunnelFrameReassembler {
    fn default() -> Self {
        Self::new()
    }
}

impl TunnelFrameReassembler {
    pub fn new() -> Self {
        Self {
            streams: HashMap::new(),
            max_streams: MAX_CONCURRENT_TUNNEL_STREAMS,
            max_total_bytes: MAX_TUNNEL_STREAM_BYTES,
            window_frames: DEFAULT_WINDOW_FRAMES,
            window_bytes: DEFAULT_WINDOW_BYTES,
        }
    }

    pub fn push(&mut self, frame: TunnelChunkFrame) -> Result<TunnelReassemblyStep, String> {
        if frame.protocol != OORTY_TUNNEL_FRAME_PROTOCOL
            || frame.version != OORTY_TUNNEL_FRAME_VERSION
            || frame.frame_type != "tunnel-chunk"
        {
            return Err("Unexpected tunnel frame header".to_string());
        }
        if frame.chunk_count == 0 || frame.chunk_index >= frame.chunk_count {
            return Err("Invalid tunnel chunk ordering".to_string());
        }
        if frame.byte_length > MAX_TUNNEL_CHUNK_BYTES {
            return Err("Tunnel chunk byteLength exceeds limit".to_string());
        }
        if frame.total_bytes > self.max_total_bytes {
            return Err("Tunnel stream totalBytes exceeds limit".to_string());
        }
        if frame.sha256.len() != 64
            || !frame
                .sha256
                .bytes()
                .all(|b| matches!(b, b'0'..=b'9' | b'a'..=b'f'))
        {
            return Err("Tunnel stream sha256 must be lowercase hex".to_string());
        }
        if frame.encoding != "base64url" {
            return Err(format!("Unsupported tunnel encoding '{}'", frame.encoding));
        }

        let decoded = URL_SAFE_NO_PAD
            .decode(frame.payload.as_bytes())
            .or_else(|_| URL_SAFE.decode(frame.payload.as_bytes()))
            .map_err(|e| format!("Invalid base64url payload: {e}"))?;
        if decoded.len() != frame.byte_length {
            return Err("Tunnel chunk payload length mismatch".to_string());
        }

        if !self.streams.contains_key(&frame.stream_id) {
            if self.streams.len() >= self.max_streams {
                return Err("Too many concurrent tunnel streams".to_string());
            }
            self.streams.insert(
                frame.stream_id.clone(),
                PendingTunnelStream {
                    kind: frame.kind,
                    chunk_count: frame.chunk_count,
                    total_bytes: frame.total_bytes,
                    sha256: frame.sha256.clone(),
                    received_bytes: 0,
                    chunks: HashMap::new(),
                    meta: frame.meta.clone(),
                },
            );
        }

        let stream = self.streams.get_mut(&frame.stream_id).unwrap();
        if stream.chunk_count != frame.chunk_count
            || stream.total_bytes != frame.total_bytes
            || stream.sha256 != frame.sha256
            || (stream.kind.is_some() && frame.kind.is_some() && stream.kind != frame.kind)
        {
            self.streams.remove(&frame.stream_id);
            return Err("Tunnel stream metadata changed mid-transfer".to_string());
        }
        if stream.kind.is_none() && frame.kind.is_some() {
            stream.kind = frame.kind;
        }
        if stream.meta.is_none() && frame.meta.is_some() {
            stream.meta = frame.meta.clone();
        }

        if !stream.chunks.contains_key(&frame.chunk_index) {
            if stream.received_bytes + decoded.len() > stream.total_bytes {
                self.streams.remove(&frame.stream_id);
                return Err("Tunnel stream received bytes exceeded declared totalBytes".to_string());
            }
            stream.received_bytes += decoded.len();
            stream.chunks.insert(frame.chunk_index, decoded);
        }

        let ack = TunnelAckFrame {
            protocol: OORTY_TUNNEL_FRAME_PROTOCOL.to_string(),
            version: OORTY_TUNNEL_FRAME_VERSION,
            frame_type: "tunnel-ack".to_string(),
            stream_id: frame.stream_id.clone(),
            acked_index: frame.chunk_index,
            acked_bytes: frame.byte_length,
            window_frames: self.window_frames,
            window_bytes: self.window_bytes,
        };

        if stream.chunks.len() < stream.chunk_count {
            return Ok(TunnelReassemblyStep::Incomplete(ack));
        }

        let mut completed = self.streams.remove(&frame.stream_id).unwrap();
        let mut assembled = Vec::with_capacity(completed.total_bytes);
        for idx in 0..completed.chunk_count {
            let part = completed
                .chunks
                .remove(&idx)
                .ok_or_else(|| format!("Missing tunnel chunk {idx}"))?;
            assembled.extend_from_slice(&part);
        }

        if assembled.len() != completed.total_bytes {
            return Err("Reassembled tunnel payload length mismatch".to_string());
        }
        let actual_sha256 = hex::encode(Sha256::digest(&assembled));
        if actual_sha256 != completed.sha256 {
            return Err("Reassembled tunnel payload sha256 mismatch".to_string());
        }

        Ok(TunnelReassemblyStep::Complete(ReassembledTunnelPayload {
            stream_id: frame.stream_id,
            kind: completed.kind,
            payload: assembled,
            sha256: actual_sha256,
            meta: completed.meta,
            ack,
        }))
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TunnelStartRequest {
    pub mode: TunnelTransportMode,
    pub local_port: u16,
    #[serde(default)]
    pub quick_provider: Option<QuickTunnelProvider>,
    #[serde(default)]
    pub bore_server: Option<String>,
    #[serde(default)]
    pub user_relay_url: Option<String>,
    #[serde(default)]
    pub relay_room_id: Option<String>,
    #[serde(default)]
    pub relay_token: Option<String>,
    #[serde(default)]
    pub lan_host: Option<String>,
    #[serde(default)]
    pub pairing_secret: Option<String>,
    #[serde(default)]
    pub gateway_auth_token: Option<String>,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TunnelStatus {
    pub active: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub mode: Option<TunnelTransportMode>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub provider: Option<QuickTunnelProvider>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub public_url: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub local_port: Option<u16>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub relay_room_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub pairing_url: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub binary_path: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub last_error: Option<String>,
}

/// Validates a user-supplied self-hosted `sync-relay` WebSocket URL.
/// Enforces the 100% self-hosted invariant (rejecting external Sednium-hosted relay URLs).
pub fn validate_user_sync_relay_url(raw: &str) -> Result<String, String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Err("UserSyncRelay requires a self-hosted ws:// or wss:// URL".to_string());
    }
    let mut parsed =
        Url::parse(trimmed).map_err(|e| format!("Invalid UserSyncRelay URL '{}': {}", trimmed, e))?;
    match parsed.scheme() {
        "ws" | "wss" => {}
        other => {
            return Err(format!(
                "UserSyncRelay URL must use ws:// or wss:// (got '{}://')",
                other
            ));
        }
    }
    let Some(host) = parsed.host_str() else {
        return Err("UserSyncRelay URL is missing a host".to_string());
    };
    if host.eq_ignore_ascii_case(DISALLOWED_HOSTED_RELAY) {
        return Err(
            "External hosted relay is disabled; provide your own self-hosted sync-relay URL"
                .to_string(),
        );
    }
    parsed.set_query(None);
    parsed.set_fragment(None);
    if parsed.path().is_empty() || parsed.path() == "/" {
        parsed.set_path(OORTY_SYNC_RELAY_PATH);
    }
    Ok(parsed.to_string())
}

/// Builds a room-authenticated WebSocket endpoint URL for a self-hosted `sync-relay`.
pub fn build_user_relay_ws_url(
    base_url: &str,
    role: &str,
    room_id: &str,
    token: &str,
) -> Result<String, String> {
    if role != "host" && role != "client" {
        return Err(format!("Invalid relay role '{}'", role));
    }
    let normalized = validate_user_sync_relay_url(base_url)?;
    let mut parsed =
        Url::parse(&normalized).map_err(|e| format!("Invalid relay URL: {}", e))?;
    parsed
        .query_pairs_mut()
        .append_pair("role", role)
        .append_pair("room", room_id)
        .append_pair("token", token);
    Ok(parsed.to_string())
}

/// Parses a live `trycloudflare.com` tunnel URL from `cloudflared tunnel --url` output.
pub fn parse_cloudflared_tunnel_url(line: &str) -> Option<String> {
    for token in line.split_whitespace() {
        let trimmed = token.trim_matches(|c: char| matches!(c, '|' | '"' | '\'' | ',' | ')' | '('));
        if let Some(idx) = trimmed.find("https://") {
            let candidate = &trimmed[idx..];
            if candidate.contains(".trycloudflare.com") {
                if let Ok(parsed) = Url::parse(candidate) {
                    return Some(parsed.to_string().trim_end_matches('/').to_string());
                }
            }
        }
    }
    None
}

/// Parses a live `bore local` listening endpoint from `bore` output.
pub fn parse_bore_tunnel_url(line: &str, fallback_server: &str) -> Option<String> {
    let lower = line.to_ascii_lowercase();
    let marker = "listening at ";
    let idx = lower.find(marker)?;
    let rest = line[idx + marker.len()..].trim();
    let addr_token = rest
        .split_whitespace()
        .next()?
        .trim_matches(|c: char| matches!(c, '"' | '\'' | ',' | '.'));
    let (raw_host, port_str) = addr_token.rsplit_once(':')?;
    let port: u16 = port_str.parse().ok()?;
    let host = if raw_host.is_empty() || raw_host == "0.0.0.0" {
        fallback_server.trim()
    } else {
        raw_host
    };
    if host.is_empty() {
        return None;
    }
    Some(format!("http://{}:{}", host, port))
}

/// Detects the primary non-loopback LAN IPv4 address.
pub fn detect_lan_ip() -> String {
    if let Ok(socket) = std::net::UdpSocket::bind("0.0.0.0:0") {
        if socket.connect("8.8.8.8:80").is_ok() {
            if let Ok(addr) = socket.local_addr() {
                let ip = addr.ip().to_string();
                if ip != "0.0.0.0" && !ip.starts_with("127.") {
                    return ip;
                }
            }
        }
    }
    "127.0.0.1".to_string()
}

fn generate_random_b64(len: usize) -> String {
    let mut bytes = vec![0u8; len];
    rand::rng().fill_bytes(&mut bytes);
    URL_SAFE_NO_PAD.encode(bytes)
}

/// Builds status and pairing URL for `LanDirect` mode.
pub fn build_lan_direct_status(
    local_port: u16,
    lan_host: Option<&str>,
    pairing_secret: Option<&str>,
) -> TunnelStatus {
    let host = lan_host
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string)
        .unwrap_or_else(detect_lan_ip);
    let public_url = format!("http://{}:{}", host, local_port);
    let pairing_url = match pairing_secret.map(str::trim).filter(|s| !s.is_empty()) {
        Some(secret) => format!(
            "oorty://sync?host={}&port={}&secret={}&surface=mobile-remote",
            host, local_port, secret
        ),
        None => format!(
            "oorty://sync?host={}&port={}&surface=mobile-remote",
            host, local_port
        ),
    };
    TunnelStatus {
        active: true,
        mode: Some(TunnelTransportMode::LanDirect),
        provider: None,
        public_url: Some(public_url),
        local_port: Some(local_port),
        relay_room_id: None,
        pairing_url: Some(pairing_url),
        binary_path: None,
        last_error: None,
    }
}

/// Supervises self-hosted remote access transports (`QuickTunnel`, `UserSyncRelay`, `LanDirect`).
pub struct TunnelSupervisor {
    runtime_manager: Arc<RuntimeManager>,
    status: Arc<Mutex<TunnelStatus>>,
    shutdown_tx: Arc<Mutex<Option<broadcast::Sender<()>>>>,
    child_pid: Arc<Mutex<Option<u32>>>,
}

impl Default for TunnelSupervisor {
    fn default() -> Self {
        Self::new()
    }
}

impl Drop for TunnelSupervisor {
    fn drop(&mut self) {
        let _ = self.stop();
    }
}

impl TunnelSupervisor {
    pub fn new() -> Self {
        Self::with_runtime_manager(Arc::new(RuntimeManager::new()))
    }

    pub fn with_runtime_manager(runtime_manager: Arc<RuntimeManager>) -> Self {
        Self {
            runtime_manager,
            status: Arc::new(Mutex::new(TunnelStatus::default())),
            shutdown_tx: Arc::new(Mutex::new(None)),
            child_pid: Arc::new(Mutex::new(None)),
        }
    }

    pub fn status(&self) -> TunnelStatus {
        self.status.lock().unwrap().clone()
    }

    pub fn stop(&self) -> TunnelStatus {
        if let Some(tx) = self.shutdown_tx.lock().unwrap().take() {
            let _ = tx.send(());
        }
        if let Some(pid) = self.child_pid.lock().unwrap().take() {
            terminate_pid(pid);
        }
        let reset = TunnelStatus::default();
        *self.status.lock().unwrap() = reset.clone();
        reset
    }

    pub async fn start(&self, request: TunnelStartRequest) -> Result<TunnelStatus, String> {
        if request.local_port == 0 {
            return Err("local_port must be non-zero".to_string());
        }
        self.stop();

        match request.mode {
            TunnelTransportMode::LanDirect => {
                let status = build_lan_direct_status(
                    request.local_port,
                    request.lan_host.as_deref(),
                    request.pairing_secret.as_deref(),
                );
                *self.status.lock().unwrap() = status.clone();
                Ok(status)
            }
            TunnelTransportMode::UserSyncRelay => self.start_user_sync_relay(request).await,
            TunnelTransportMode::QuickTunnel => self.start_quick_tunnel(request).await,
        }
    }

    async fn start_user_sync_relay(
        &self,
        request: TunnelStartRequest,
    ) -> Result<TunnelStatus, String> {
        let raw_url = request
            .user_relay_url
            .as_deref()
            .ok_or_else(|| "UserSyncRelay mode requires userRelayUrl".to_string())?;
        let normalized_url = validate_user_sync_relay_url(raw_url)?;
        let room_id = request
            .relay_room_id
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(str::to_string)
            .unwrap_or_else(|| generate_random_b64(18));
        let token = request
            .relay_token
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(str::to_string)
            .unwrap_or_else(|| generate_random_b64(32));
        let gateway_auth_token = request
            .gateway_auth_token
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(str::to_string);

        let host_ws_url = build_user_relay_ws_url(&normalized_url, "host", &room_id, &token)?;
        let client_ws_url = build_user_relay_ws_url(&normalized_url, "client", &room_id, &token)?;

        let (shutdown_tx, _) = broadcast::channel(4);
        *self.shutdown_tx.lock().unwrap() = Some(shutdown_tx.clone());

        let status = TunnelStatus {
            active: true,
            mode: Some(TunnelTransportMode::UserSyncRelay),
            provider: None,
            public_url: Some(normalized_url),
            local_port: Some(request.local_port),
            relay_room_id: Some(room_id),
            pairing_url: Some(client_ws_url),
            binary_path: None,
            last_error: None,
        };
        *self.status.lock().unwrap() = status.clone();

        let status_arc = Arc::clone(&self.status);
        let local_port = request.local_port;
        tokio::spawn(async move {
            run_user_relay_bridge(
                host_ws_url,
                local_port,
                gateway_auth_token,
                shutdown_tx,
                status_arc,
            )
            .await;
        });

        Ok(status)
    }

    async fn start_quick_tunnel(&self, request: TunnelStartRequest) -> Result<TunnelStatus, String> {
        let provider = request
            .quick_provider
            .unwrap_or(QuickTunnelProvider::Cloudflared);
        let engine = match provider {
            QuickTunnelProvider::Cloudflared => RuntimeEngineKind::Cloudflared,
            QuickTunnelProvider::Bore => RuntimeEngineKind::Bore,
        };

        let binary_path = match self.runtime_manager.resolve_active_binary(engine) {
            Some(path) => path,
            None => {
                self.runtime_manager
                    .install(engine, None)
                    .await
                    .map_err(|e| format!("Failed to install {} runtime: {}", engine, e))?;
                self.runtime_manager
                    .resolve_active_binary(engine)
                    .ok_or_else(|| {
                        format!(
                            "{} runtime installed into {} but binary was not found",
                            engine,
                            self.runtime_manager.root().display()
                        )
                    })?
            }
        };

        let bore_server = request
            .bore_server
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .unwrap_or("bore.pub")
            .to_string();

        let mut cmd = Command::new(&binary_path);
        match provider {
            QuickTunnelProvider::Cloudflared => {
                cmd.args([
                    "tunnel",
                    "--url",
                    &format!("http://127.0.0.1:{}", request.local_port),
                    "--no-autoupdate",
                ]);
            }
            QuickTunnelProvider::Bore => {
                cmd.args([
                    "local",
                    &request.local_port.to_string(),
                    "--to",
                    &bore_server,
                ]);
            }
        }
        cmd.stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped());

        let mut child = cmd
            .spawn()
            .map_err(|e| format!("Failed to spawn {}: {}", binary_path.display(), e))?;
        if let Some(pid) = child.id() {
            *self.child_pid.lock().unwrap() = Some(pid);
        }

        let (shutdown_tx, _) = broadcast::channel(4);
        *self.shutdown_tx.lock().unwrap() = Some(shutdown_tx.clone());

        let (url_tx, url_rx) = oneshot::channel::<Result<String, String>>();
        let url_tx = Arc::new(Mutex::new(Some(url_tx)));

        if let Some(stdout) = child.stdout.take() {
            let url_tx = Arc::clone(&url_tx);
            let bore_server = bore_server.clone();
            tokio::spawn(async move {
                let mut lines = BufReader::new(stdout).lines();
                while let Ok(Some(line)) = lines.next_line().await {
                    let parsed = match provider {
                        QuickTunnelProvider::Cloudflared => parse_cloudflared_tunnel_url(&line),
                        QuickTunnelProvider::Bore => parse_bore_tunnel_url(&line, &bore_server),
                    };
                    if let Some(url) = parsed {
                        if let Some(sender) = url_tx.lock().unwrap().take() {
                            let _ = sender.send(Ok(url));
                        }
                    }
                }
            });
        }

        if let Some(stderr) = child.stderr.take() {
            let url_tx = Arc::clone(&url_tx);
            let bore_server = bore_server.clone();
            tokio::spawn(async move {
                let mut lines = BufReader::new(stderr).lines();
                while let Ok(Some(line)) = lines.next_line().await {
                    let parsed = match provider {
                        QuickTunnelProvider::Cloudflared => parse_cloudflared_tunnel_url(&line),
                        QuickTunnelProvider::Bore => parse_bore_tunnel_url(&line, &bore_server),
                    };
                    if let Some(url) = parsed {
                        if let Some(sender) = url_tx.lock().unwrap().take() {
                            let _ = sender.send(Ok(url));
                        }
                    }
                }
            });
        }

        let mut shutdown_rx = shutdown_tx.subscribe();
        let status_arc = Arc::clone(&self.status);
        let child_pid_arc = Arc::clone(&self.child_pid);
        let url_tx_exit = Arc::clone(&url_tx);
        tokio::spawn(async move {
            tokio::select! {
                exit = child.wait() => {
                    *child_pid_arc.lock().unwrap() = None;
                    let msg = match exit {
                        Ok(s) => format!("Tunnel process exited with status {}", s),
                        Err(e) => format!("Tunnel process wait failed: {}", e),
                    };
                    if let Some(sender) = url_tx_exit.lock().unwrap().take() {
                        let _ = sender.send(Err(msg.clone()));
                    }
                    let mut guard = status_arc.lock().unwrap();
                    if guard.active {
                        guard.active = false;
                        guard.last_error = Some(msg);
                    }
                }
                _ = shutdown_rx.recv() => {
                    let _ = child.kill().await;
                    let _ = child.wait().await;
                    *child_pid_arc.lock().unwrap() = None;
                }
            }
        });

        let public_url = match tokio::time::timeout(Duration::from_secs(15), url_rx).await {
            Ok(Ok(Ok(url))) => url,
            Ok(Ok(Err(err))) => {
                self.stop();
                return Err(err);
            }
            Ok(Err(_)) => {
                self.stop();
                return Err("Tunnel URL discovery channel closed unexpectedly".to_string());
            }
            Err(_) => {
                self.stop();
                return Err(format!(
                    "Timed out waiting for {} to report a live tunnel URL",
                    engine
                ));
            }
        };

        let status = TunnelStatus {
            active: true,
            mode: Some(TunnelTransportMode::QuickTunnel),
            provider: Some(provider),
            public_url: Some(public_url.clone()),
            local_port: Some(request.local_port),
            relay_room_id: None,
            pairing_url: Some(format!("{}?surface=mobile-remote", public_url)),
            binary_path: Some(binary_path.to_string_lossy().into_owned()),
            last_error: None,
        };
        *self.status.lock().unwrap() = status.clone();
        Ok(status)
    }
}

enum WsStreamInbound {
    Frame { is_binary: bool, data: Vec<u8> },
    Close,
}

fn send_chunked_tunnel_frames(
    relay_out: &mpsc::UnboundedSender<TungsteniteMessage>,
    stream_id: &str,
    kind: Option<TunnelFrameKind>,
    payload: &[u8],
    meta: Option<serde_json::Map<String, serde_json::Value>>,
) {
    let Ok(frames) = chunk_tunnel_payload(
        stream_id,
        kind,
        payload,
        meta,
        DEFAULT_TUNNEL_CHUNK_BYTES,
    ) else {
        return;
    };
    for frame in frames {
        if let Ok(json) = serde_json::to_string(&frame) {
            if relay_out.send(TungsteniteMessage::Text(json.into())).is_err() {
                break;
            }
        }
    }
}

fn sanitize_local_request_path(raw: Option<&str>, fallback: &str) -> String {
    let candidate = raw.unwrap_or(fallback).trim();
    if candidate.is_empty() {
        return fallback.to_string();
    }
    if candidate.starts_with('/') && !candidate.starts_with("//") {
        candidate.to_string()
    } else if let Ok(parsed) = Url::parse(candidate) {
        let mut path = parsed.path().to_string();
        if let Some(q) = parsed.query() {
            path.push('?');
            path.push_str(q);
        }
        if path.is_empty() {
            fallback.to_string()
        } else {
            path
        }
    } else {
        format!("/{}", candidate.trim_start_matches('/'))
    }
}

async fn proxy_tunnel_http_request(
    http_client: reqwest::Client,
    local_port: u16,
    stream_id: String,
    payload: Vec<u8>,
    meta: Option<serde_json::Map<String, serde_json::Value>>,
    relay_out: mpsc::UnboundedSender<TungsteniteMessage>,
) {
    let method_str = meta
        .as_ref()
        .and_then(|m| m.get("method"))
        .and_then(|v| v.as_str())
        .unwrap_or("GET");
    let method = reqwest::Method::from_bytes(method_str.as_bytes()).unwrap_or(reqwest::Method::GET);
    let path = sanitize_local_request_path(
        meta.as_ref()
            .and_then(|m| m.get("path"))
            .and_then(|v| v.as_str()),
        "/",
    );
    let target_url = format!("http://127.0.0.1:{}{}", local_port, path);

    let mut builder = http_client.request(method, &target_url);
    if let Some(headers_obj) = meta
        .as_ref()
        .and_then(|m| m.get("headers"))
        .and_then(|v| v.as_object())
    {
        for (name, val) in headers_obj {
            let lower = name.to_ascii_lowercase();
            if matches!(
                lower.as_str(),
                "host" | "connection" | "content-length" | "transfer-encoding"
            ) {
                continue;
            }
            if let Some(val_str) = val.as_str() {
                if let (Ok(hname), Ok(hval)) = (
                    reqwest::header::HeaderName::from_bytes(name.as_bytes()),
                    reqwest::header::HeaderValue::from_str(val_str),
                ) {
                    builder = builder.header(hname, hval);
                }
            }
        }
    }
    if !payload.is_empty() {
        builder = builder.body(payload);
    }

    match builder.send().await {
        Ok(resp) => {
            let status_code = resp.status().as_u16();
            let mut resp_headers = serde_json::Map::new();
            for (k, v) in resp.headers() {
                let lower = k.as_str().to_ascii_lowercase();
                if matches!(lower.as_str(), "connection" | "transfer-encoding") {
                    continue;
                }
                if let Ok(val_str) = v.to_str() {
                    resp_headers.insert(
                        k.as_str().to_string(),
                        serde_json::Value::String(val_str.to_string()),
                    );
                }
            }
            let body_bytes = resp.bytes().await.map(|b| b.to_vec()).unwrap_or_default();
            let mut resp_meta = serde_json::Map::new();
            resp_meta.insert("statusCode".to_string(), serde_json::json!(status_code));
            resp_meta.insert(
                "headers".to_string(),
                serde_json::Value::Object(resp_headers),
            );
            send_chunked_tunnel_frames(
                &relay_out,
                &stream_id,
                Some(TunnelFrameKind::HttpResponse),
                &body_bytes,
                Some(resp_meta),
            );
        }
        Err(err) => {
            let mut resp_meta = serde_json::Map::new();
            resp_meta.insert("statusCode".to_string(), serde_json::json!(502));
            let err_body = format!("Upstream RemoteGateway HTTP error: {err}").into_bytes();
            send_chunked_tunnel_frames(
                &relay_out,
                &stream_id,
                Some(TunnelFrameKind::HttpResponse),
                &err_body,
                Some(resp_meta),
            );
        }
    }
}

async fn bridge_local_ws_stream(
    local_port: u16,
    gateway_auth_token: Option<String>,
    stream_id: String,
    meta: Option<serde_json::Map<String, serde_json::Value>>,
    mut inbound_rx: mpsc::Receiver<WsStreamInbound>,
    relay_out: mpsc::UnboundedSender<TungsteniteMessage>,
    ws_streams: Arc<Mutex<HashMap<String, mpsc::Sender<WsStreamInbound>>>>,
) {
    let path = sanitize_local_request_path(
        meta.as_ref()
            .and_then(|m| m.get("path"))
            .and_then(|v| v.as_str()),
        "/ws",
    );
    let local_ws_url = format!("ws://127.0.0.1:{}{}", local_port, path);

    let req_result = local_ws_url.into_client_request().map(|mut req| {
        if let Ok(origin_val) = format!("http://127.0.0.1:{}", local_port).parse() {
            req.headers_mut().insert(ORIGIN, origin_val);
        }
        if let Some(headers_obj) = meta
            .as_ref()
            .and_then(|m| m.get("headers"))
            .and_then(|v| v.as_object())
        {
            if let Some(cookie) = headers_obj.get("cookie").or_else(|| headers_obj.get("Cookie")).and_then(|v| v.as_str()) {
                if let Ok(val) = cookie.parse() {
                    req.headers_mut().insert(COOKIE, val);
                }
            }
            if let Some(proto) = headers_obj
                .get("sec-websocket-protocol")
                .or_else(|| headers_obj.get("Sec-WebSocket-Protocol"))
                .and_then(|v| v.as_str())
            {
                if let Ok(val) = proto.parse() {
                    req.headers_mut().insert(SEC_WEBSOCKET_PROTOCOL, val);
                }
            }
            if let Some(auth) = headers_obj
                .get("authorization")
                .or_else(|| headers_obj.get("Authorization"))
                .and_then(|v| v.as_str())
            {
                if let Ok(val) = auth.parse() {
                    req.headers_mut().insert(AUTHORIZATION, val);
                }
            }
        }
        if !req.headers().contains_key(AUTHORIZATION) {
            if let Some(token) = gateway_auth_token.as_deref() {
                if let Ok(val) = format!("Bearer {}", token).parse() {
                    req.headers_mut().insert(AUTHORIZATION, val);
                }
            }
        }
        req
    });

    let req = match req_result {
        Ok(r) => r,
        Err(err) => {
            let mut close_meta = serde_json::Map::new();
            close_meta.insert("reason".to_string(), serde_json::json!(err.to_string()));
            send_chunked_tunnel_frames(
                &relay_out,
                &stream_id,
                Some(TunnelFrameKind::WsClose),
                &[],
                Some(close_meta),
            );
            ws_streams.lock().unwrap().remove(&stream_id);
            return;
        }
    };

    let (local_ws, _) = match tokio_tungstenite::connect_async(req).await {
        Ok(conn) => conn,
        Err(err) => {
            let mut close_meta = serde_json::Map::new();
            close_meta.insert("reason".to_string(), serde_json::json!(err.to_string()));
            send_chunked_tunnel_frames(
                &relay_out,
                &stream_id,
                Some(TunnelFrameKind::WsClose),
                &[],
                Some(close_meta),
            );
            ws_streams.lock().unwrap().remove(&stream_id);
            return;
        }
    };

    let (mut local_tx, mut local_rx) = local_ws.split();
    loop {
        tokio::select! {
            inbound = inbound_rx.recv() => {
                match inbound {
                    Some(WsStreamInbound::Frame { is_binary, data }) => {
                        let msg = if is_binary {
                            TungsteniteMessage::Binary(data.into())
                        } else {
                            match String::from_utf8(data) {
                                Ok(text) => TungsteniteMessage::Text(text.into()),
                                Err(err) => TungsteniteMessage::Binary(err.into_bytes().into()),
                            }
                        };
                        if local_tx.send(msg).await.is_err() {
                            break;
                        }
                    }
                    Some(WsStreamInbound::Close) | None => {
                        let _ = local_tx.send(TungsteniteMessage::Close(None)).await;
                        break;
                    }
                }
            }
            outbound = local_rx.next() => {
                match outbound {
                    Some(Ok(TungsteniteMessage::Text(text))) => {
                        let mut frame_meta = serde_json::Map::new();
                        frame_meta.insert("opcode".to_string(), serde_json::json!("text"));
                        send_chunked_tunnel_frames(
                            &relay_out,
                            &stream_id,
                            Some(TunnelFrameKind::WsFrame),
                            text.as_bytes(),
                            Some(frame_meta),
                        );
                    }
                    Some(Ok(TungsteniteMessage::Binary(bytes))) => {
                        let mut frame_meta = serde_json::Map::new();
                        frame_meta.insert("opcode".to_string(), serde_json::json!("binary"));
                        send_chunked_tunnel_frames(
                            &relay_out,
                            &stream_id,
                            Some(TunnelFrameKind::WsFrame),
                            &bytes,
                            Some(frame_meta),
                        );
                    }
                    Some(Ok(TungsteniteMessage::Close(_))) | Some(Err(_)) | None => {
                        send_chunked_tunnel_frames(
                            &relay_out,
                            &stream_id,
                            Some(TunnelFrameKind::WsClose),
                            &[],
                            None,
                        );
                        break;
                    }
                    Some(Ok(_)) => {}
                }
            }
        }
    }
    ws_streams.lock().unwrap().remove(&stream_id);
}

async fn run_user_relay_bridge(
    host_ws_url: String,
    local_port: u16,
    gateway_auth_token: Option<String>,
    shutdown_tx: broadcast::Sender<()>,
    status: Arc<Mutex<TunnelStatus>>,
) {
    let mut shutdown_rx = shutdown_tx.subscribe();
    let mut backoff = Duration::from_secs(1);
    let http_client = reqwest::Client::builder()
        .connect_timeout(Duration::from_secs(10))
        .timeout(Duration::from_secs(60))
        .build()
        .unwrap_or_else(|_| reqwest::Client::new());

    loop {
        if shutdown_rx.try_recv().is_ok() {
            break;
        }

        match tokio_tungstenite::connect_async(&host_ws_url).await {
            Ok((relay_ws, _)) => {
                backoff = Duration::from_secs(1);
                if let Ok(mut guard) = status.lock() {
                    guard.last_error = None;
                }

                let (mut relay_tx, mut relay_rx) = relay_ws.split();
                let (out_tx, mut out_rx) = mpsc::unbounded_channel::<TungsteniteMessage>();
                let writer_task = tokio::spawn(async move {
                    while let Some(msg) = out_rx.recv().await {
                        if relay_tx.send(msg).await.is_err() {
                            break;
                        }
                    }
                    let _ = relay_tx.send(TungsteniteMessage::Close(None)).await;
                });

                let mut reassembler = TunnelFrameReassembler::new();
                let ws_streams: Arc<Mutex<HashMap<String, mpsc::Sender<WsStreamInbound>>>> =
                    Arc::new(Mutex::new(HashMap::new()));

                loop {
                    tokio::select! {
                        _ = shutdown_rx.recv() => {
                            let senders: Vec<_> = ws_streams
                                .lock()
                                .unwrap()
                                .drain()
                                .map(|(_, tx)| tx)
                                .collect();
                            for tx in senders {
                                let _ = tx.try_send(WsStreamInbound::Close);
                            }
                            drop(out_tx);
                            let _ = writer_task.await;
                            return;
                        }
                        msg = relay_rx.next() => {
                            let raw_text = match msg {
                                Some(Ok(TungsteniteMessage::Text(text))) => text.to_string(),
                                Some(Ok(TungsteniteMessage::Binary(bytes))) => {
                                    match String::from_utf8(bytes.to_vec()) {
                                        Ok(s) => s,
                                        Err(_) => continue,
                                    }
                                }
                                Some(Ok(TungsteniteMessage::Ping(p))) => {
                                    let _ = out_tx.send(TungsteniteMessage::Pong(p));
                                    continue;
                                }
                                Some(Ok(TungsteniteMessage::Pong(_))) => continue,
                                Some(Ok(TungsteniteMessage::Close(_))) | Some(Err(_)) | None => break,
                                Some(Ok(_)) => continue,
                            };

                            let Ok(parsed) = parse_tunnel_frame(&raw_text) else {
                                continue;
                            };
                            let TunnelFrame::Chunk(chunk) = parsed else {
                                continue;
                            };

                            let step = match reassembler.push(chunk) {
                                Ok(step) => step,
                                Err(_) => continue,
                            };

                            match step {
                                TunnelReassemblyStep::Incomplete(ack) => {
                                    if let Ok(ack_json) = serde_json::to_string(&ack) {
                                        let _ = out_tx.send(TungsteniteMessage::Text(ack_json.into()));
                                    }
                                }
                                TunnelReassemblyStep::Complete(assembled) => {
                                    if let Ok(ack_json) = serde_json::to_string(&assembled.ack) {
                                        let _ = out_tx.send(TungsteniteMessage::Text(ack_json.into()));
                                    }
                                    match assembled.kind.unwrap_or(TunnelFrameKind::Raw) {
                                        TunnelFrameKind::HttpRequest => {
                                            let client = http_client.clone();
                                            let relay_out = out_tx.clone();
                                            tokio::spawn(proxy_tunnel_http_request(
                                                client,
                                                local_port,
                                                assembled.stream_id,
                                                assembled.payload,
                                                assembled.meta,
                                                relay_out,
                                            ));
                                        }
                                        TunnelFrameKind::WsOpen => {
                                            let (ws_in_tx, ws_in_rx) = mpsc::channel(64);
                                            ws_streams
                                                .lock()
                                                .unwrap()
                                                .insert(assembled.stream_id.clone(), ws_in_tx);
                                            tokio::spawn(bridge_local_ws_stream(
                                                local_port,
                                                gateway_auth_token.clone(),
                                                assembled.stream_id,
                                                assembled.meta,
                                                ws_in_rx,
                                                out_tx.clone(),
                                                Arc::clone(&ws_streams),
                                            ));
                                        }
                                        TunnelFrameKind::WsFrame | TunnelFrameKind::Raw => {
                                            let is_binary = assembled
                                                .meta
                                                .as_ref()
                                                .and_then(|m| m.get("opcode"))
                                                .and_then(|v| v.as_str())
                                                == Some("binary");
                                            let existing = ws_streams
                                                .lock()
                                                .unwrap()
                                                .get(&assembled.stream_id)
                                                .cloned();
                                            if let Some(tx) = existing {
                                                let _ = tx
                                                    .send(WsStreamInbound::Frame {
                                                        is_binary,
                                                        data: assembled.payload,
                                                    })
                                                    .await;
                                            } else if assembled.kind.unwrap_or(TunnelFrameKind::Raw)
                                                == TunnelFrameKind::Raw
                                            {
                                                let (ws_in_tx, ws_in_rx) = mpsc::channel(64);
                                                let _ = ws_in_tx
                                                    .send(WsStreamInbound::Frame {
                                                        is_binary,
                                                        data: assembled.payload,
                                                    })
                                                    .await;
                                                ws_streams
                                                    .lock()
                                                    .unwrap()
                                                    .insert(assembled.stream_id.clone(), ws_in_tx);
                                                tokio::spawn(bridge_local_ws_stream(
                                                    local_port,
                                                    gateway_auth_token.clone(),
                                                    assembled.stream_id,
                                                    assembled.meta,
                                                    ws_in_rx,
                                                    out_tx.clone(),
                                                    Arc::clone(&ws_streams),
                                                ));
                                            }
                                        }
                                        TunnelFrameKind::WsClose => {
                                            let existing = ws_streams
                                                .lock()
                                                .unwrap()
                                                .remove(&assembled.stream_id);
                                            if let Some(tx) = existing {
                                                let _ = tx.send(WsStreamInbound::Close).await;
                                            }
                                        }
                                        TunnelFrameKind::HttpResponse => {}
                                    }
                                }
                            }
                        }
                    }
                }

                let senders: Vec<_> = ws_streams
                    .lock()
                    .unwrap()
                    .drain()
                    .map(|(_, tx)| tx)
                    .collect();
                for tx in senders {
                    let _ = tx.try_send(WsStreamInbound::Close);
                }
                drop(out_tx);
                let _ = writer_task.await;
            }
            Err(err) => {
                if let Ok(mut guard) = status.lock() {
                    guard.last_error = Some(format!("Relay connection failed: {}", err));
                }
            }
        }

        tokio::select! {
            _ = shutdown_rx.recv() => break,
            _ = tokio::time::sleep(backoff) => {}
        }
        backoff = (backoff * 2).min(Duration::from_secs(30));
    }
}

fn terminate_pid(pid: u32) {
    #[cfg(unix)]
    {
        let _ = std::process::Command::new("kill")
            .args(["-TERM", &pid.to_string()])
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .status();
    }
    #[cfg(windows)]
    {
        let _ = std::process::Command::new("taskkill")
            .args(["/PID", &pid.to_string(), "/T", "/F"])
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .status();
    }
}
