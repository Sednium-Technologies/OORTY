use reqwest::header::{HeaderMap, HeaderValue, AUTHORIZATION, CONTENT_TYPE};
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};
use std::collections::BTreeMap;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum RosetteEndpointFlavor {
    #[serde(rename = "vercel-gateway")]
    VercelGateway,
    #[serde(rename = "rosette-server")]
    RosetteServer,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RosetteGatewayConfig {
    pub flavor: RosetteEndpointFlavor,
    pub base_url: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub api_key: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub bearer_token: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub scoped_key: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub keys_header: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub waterfall: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub opaque_gateway_state: Option<Map<String, Value>>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RosetteChatMessage {
    pub role: String,
    pub content: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RosetteChatRequest {
    pub model: String,
    pub messages: Vec<RosetteChatMessage>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub stream: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub temperature: Option<f32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub max_tokens: Option<u32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub opaque_gateway_state: Option<Map<String, Value>>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RosetteOrchestrateRequest {
    pub prompt: String,
    #[serde(default)]
    pub models: Vec<String>,
    #[serde(default)]
    pub history: Vec<RosetteChatMessage>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub ghost_mode: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub opaque_gateway_state: Option<Map<String, Value>>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RosetteRunTelemetry {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub provider: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub model: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub latency_ms: Option<u64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub prompt_tokens: Option<u64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub completion_tokens: Option<u64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub total_tokens: Option<u64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub breaker_state: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub cache_hit: Option<bool>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RosetteReply {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub id: Option<String>,
    pub content: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub model: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub finish_reason: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub opaque_gateway_state: Option<Map<String, Value>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub telemetry: Option<RosetteRunTelemetry>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RosetteOrchestrateResult {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub run_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub leader: Option<String>,
    #[serde(default)]
    pub collaborators: Vec<String>,
    pub final_output: String,
    #[serde(default)]
    pub conversation: Vec<Value>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub opaque_gateway_state: Option<Map<String, Value>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub telemetry: Option<RosetteRunTelemetry>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RosetteModelEntry {
    pub id: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub name: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub provider: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub owned_by: Option<String>,
}

const ROCKY_STATE_KEYS: &[&str] = &[
    "_rocky_telemetry",
    "_rocky_logs",
    "_rocky_rotation",
    "_rocky_breaker",
    "_rocky_rpm",
    "_rocky_cache",
    "_rocky_cache_index",
    "_rocky_context",
];

fn normalize_base_url(base_url: &str) -> String {
    base_url.trim().trim_end_matches('/').to_string()
}

fn build_headers(config: &RosetteGatewayConfig) -> Result<HeaderMap, String> {
    let mut headers = HeaderMap::new();
    headers.insert(CONTENT_TYPE, HeaderValue::from_static("application/json"));

    let bearer = config
        .bearer_token
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .or_else(|| {
            if config.flavor == RosetteEndpointFlavor::RosetteServer {
                config
                    .api_key
                    .as_deref()
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
            } else {
                None
            }
        });
    if let Some(tok) = bearer {
        let val = HeaderValue::from_str(&format!("Bearer {}", tok))
            .map_err(|e| format!("Invalid bearer token header: {}", e))?;
        headers.insert(AUTHORIZATION, val);
    }

    match config.flavor {
        RosetteEndpointFlavor::VercelGateway => {
            if let Some(scoped) = config
                .scoped_key
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty())
            {
                headers.insert(
                    "x-rocky-scoped-key",
                    HeaderValue::from_str(scoped)
                        .map_err(|e| format!("Invalid x-rocky-scoped-key header: {}", e))?,
                );
            }
            if let Some(keys) = config
                .keys_header
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty())
            {
                headers.insert(
                    "x-rocky-keys",
                    HeaderValue::from_str(keys)
                        .map_err(|e| format!("Invalid x-rocky-keys header: {}", e))?,
                );
            }
            if let Some(wf) = resolve_waterfall_header(config) {
                headers.insert(
                    "x-rocky-waterfall",
                    HeaderValue::from_str(&wf)
                        .map_err(|e| format!("Invalid x-rocky-waterfall header: {}", e))?,
                );
            }
        }
        RosetteEndpointFlavor::RosetteServer => {
            if let Some(key) = config
                .api_key
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty())
            {
                headers.insert(
                    "x-api-key",
                    HeaderValue::from_str(key)
                        .map_err(|e| format!("Invalid x-api-key header: {}", e))?,
                );
            }
            if let Some(scoped) = config
                .scoped_key
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty())
            {
                headers.insert(
                    "x-rocky-scoped-key",
                    HeaderValue::from_str(scoped)
                        .map_err(|e| format!("Invalid x-rocky-scoped-key header: {}", e))?,
                );
            }
        }
    }

    Ok(headers)
}

fn resolve_waterfall_header(config: &RosetteGatewayConfig) -> Option<String> {
    if let Some(state) = &config.opaque_gateway_state {
        if let Some(order) = state.get("waterfallOrder").and_then(|v| v.as_array()) {
            return serde_json::to_string(order).ok();
        }
        if let Some(raw) = state.get("x-rocky-waterfall") {
            return Some(match raw {
                Value::String(s) => s.clone(),
                other => other.to_string(),
            });
        }
    }
    config
        .waterfall
        .map(|flag| if flag { "true".to_string() } else { "false".to_string() })
}

fn merge_opaque_state(
    config_state: Option<&Map<String, Value>>,
    request_state: Option<&Map<String, Value>>,
) -> Option<Map<String, Value>> {
    let mut merged = Map::new();
    if let Some(s) = config_state {
        for (k, v) in s {
            merged.insert(k.clone(), v.clone());
        }
    }
    if let Some(s) = request_state {
        for (k, v) in s {
            merged.insert(k.clone(), v.clone());
        }
    }
    if merged.is_empty() {
        None
    } else {
        Some(merged)
    }
}

fn extract_rocky_state(payload: &Map<String, Value>) -> Option<Map<String, Value>> {
    let mut out = Map::new();
    for &key in ROCKY_STATE_KEYS {
        if let Some(val) = payload.get(key) {
            out.insert(key.to_string(), val.clone());
        }
    }
    for (k, v) in payload {
        if k.starts_with("_rocky_") && !out.contains_key(k) {
            out.insert(k.clone(), v.clone());
        }
    }
    if out.is_empty() {
        None
    } else {
        Some(out)
    }
}

fn extract_telemetry(payload: &Map<String, Value>, latency_ms: u64) -> Option<RosetteRunTelemetry> {
    let usage = payload.get("usage").and_then(|v| v.as_object());
    let rocky_tel = payload.get("_rocky_telemetry").and_then(|v| v.as_object());
    let rocky_cache = payload.get("_rocky_cache").and_then(|v| v.as_object());
    let rocky_breaker = payload.get("_rocky_breaker");

    let provider = rocky_tel
        .and_then(|t| t.get("provider"))
        .and_then(|v| v.as_str())
        .map(str::to_string);
    let model = rocky_tel
        .and_then(|t| t.get("model"))
        .and_then(|v| v.as_str())
        .or_else(|| payload.get("model").and_then(|v| v.as_str()))
        .map(str::to_string);
    let prompt_tokens = usage
        .and_then(|u| u.get("prompt_tokens").or_else(|| u.get("input_tokens")))
        .and_then(|v| v.as_u64());
    let completion_tokens = usage
        .and_then(|u| u.get("completion_tokens").or_else(|| u.get("output_tokens")))
        .and_then(|v| v.as_u64());
    let total_tokens = usage
        .and_then(|u| u.get("total_tokens"))
        .and_then(|v| v.as_u64())
        .or_else(|| rocky_tel.and_then(|t| t.get("tokens")).and_then(|v| v.as_u64()));
    let cache_hit = rocky_cache
        .and_then(|c| c.get("hit"))
        .and_then(|v| v.as_bool());
    let breaker_state = rocky_breaker
        .or_else(|| payload.get("breaker_snapshot"))
        .map(|v| v.to_string());

    Some(RosetteRunTelemetry {
        provider,
        model,
        latency_ms: Some(latency_ms),
        prompt_tokens,
        completion_tokens,
        total_tokens,
        breaker_state,
        cache_hit,
    })
}

fn build_vercel_chat_body(
    config: &RosetteGatewayConfig,
    request: &RosetteChatRequest,
) -> Result<Value, String> {
    let mut body = Map::new();
    body.insert("model".to_string(), Value::String(request.model.clone()));
    body.insert(
        "messages".to_string(),
        serde_json::to_value(&request.messages).map_err(|e| e.to_string())?,
    );
    if let Some(stream) = request.stream {
        body.insert("stream".to_string(), Value::Bool(stream));
    }
    if let Some(temp) = request.temperature {
        body.insert("temperature".to_string(), serde_json::json!(temp));
    }
    if let Some(max_tokens) = request.max_tokens {
        body.insert("max_tokens".to_string(), serde_json::json!(max_tokens));
    }

    if let Some(state) = merge_opaque_state(
        config.opaque_gateway_state.as_ref(),
        request.opaque_gateway_state.as_ref(),
    ) {
        let mut gw_cfg = Map::new();
        if let Some(keys_str) = config.keys_header.as_deref().filter(|s| !s.trim().is_empty()) {
            if let Ok(parsed_keys) = serde_json::from_str::<Value>(keys_str) {
                gw_cfg.insert("providerKeys".to_string(), parsed_keys);
            }
        }
        if let Some(order) = state.get("waterfallOrder") {
            gw_cfg.insert("waterfallOrder".to_string(), order.clone());
        }
        if let Some(rot) = state
            .get("_rocky_rotation")
            .or_else(|| state.get("rotationIndexes"))
        {
            gw_cfg.insert("rotationIndexes".to_string(), rot.clone());
        }
        if let Some(brk) = state
            .get("_rocky_breaker")
            .or_else(|| state.get("breakerState"))
        {
            gw_cfg.insert("breakerState".to_string(), brk.clone());
        }
        if let Some(rpm) = state.get("_rocky_rpm").or_else(|| state.get("rpmState")) {
            gw_cfg.insert("rpmState".to_string(), rpm.clone());
        }
        if let Some(cache) = state
            .get("_rocky_cache_index")
            .or_else(|| state.get("cacheIndex"))
        {
            gw_cfg.insert("cacheIndex".to_string(), cache.clone());
        }
        if let Some(ghost) = state.get("ghostMode") {
            gw_cfg.insert("ghostMode".to_string(), ghost.clone());
        }
        if !gw_cfg.is_empty() {
            body.insert("config".to_string(), Value::Object(gw_cfg));
        }
        for &key in ROCKY_STATE_KEYS {
            if let Some(val) = state.get(key) {
                body.insert(key.to_string(), val.clone());
            }
        }
    }

    Ok(Value::Object(body))
}

#[derive(Clone)]
pub struct RosetteGatewayClient {
    http: reqwest::Client,
}

impl Default for RosetteGatewayClient {
    fn default() -> Self {
        Self::new()
    }
}

impl RosetteGatewayClient {
    pub fn new() -> Self {
        Self {
            http: reqwest::Client::new(),
        }
    }

    pub fn with_client(http: reqwest::Client) -> Self {
        Self { http }
    }

    pub async fn chat(
        &self,
        config: &RosetteGatewayConfig,
        request: &RosetteChatRequest,
    ) -> Result<RosetteReply, String> {
        let base = normalize_base_url(&config.base_url);
        let headers = build_headers(config)?;
        let (url, body) = match config.flavor {
            RosetteEndpointFlavor::VercelGateway => (
                format!("{}/api/chat", base),
                build_vercel_chat_body(config, request)?,
            ),
            RosetteEndpointFlavor::RosetteServer => {
                let mut map = Map::new();
                map.insert("model".to_string(), Value::String(request.model.clone()));
                map.insert(
                    "messages".to_string(),
                    serde_json::to_value(&request.messages).map_err(|e| e.to_string())?,
                );
                if let Some(stream) = request.stream {
                    map.insert("stream".to_string(), Value::Bool(stream));
                }
                if let Some(temp) = request.temperature {
                    map.insert("temperature".to_string(), serde_json::json!(temp));
                }
                if let Some(max_tokens) = request.max_tokens {
                    map.insert("max_tokens".to_string(), serde_json::json!(max_tokens));
                }
                (format!("{}/v1/chat/completions", base), Value::Object(map))
            }
        };

        let start = std::time::Instant::now();
        let resp = self
            .http
            .post(&url)
            .headers(headers)
            .json(&body)
            .send()
            .await
            .map_err(|e| format!("Rosette chat request failed: {}", e))?;
        let status = resp.status();
        let text = resp
            .text()
            .await
            .map_err(|e| format!("Failed reading Rosette response: {}", e))?;
        let latency_ms = start.elapsed().as_millis() as u64;

        let parsed: Value = serde_json::from_str(&text).unwrap_or_else(|_| {
            serde_json::json!({ "error": text })
        });
        if !status.is_success() {
            let err_msg = parsed
                .get("error")
                .and_then(|v| v.as_str())
                .unwrap_or(&text);
            return Err(format!("Rosette chat HTTP {}: {}", status.as_u16(), err_msg));
        }

        let obj = parsed
            .as_object()
            .ok_or_else(|| "Rosette chat response was not a JSON object".to_string())?;

        let choice0 = obj
            .get("choices")
            .and_then(|v| v.as_array())
            .and_then(|arr| arr.first())
            .and_then(|v| v.as_object());

        let content = choice0
            .and_then(|c| c.get("message"))
            .and_then(|m| m.get("content"))
            .and_then(|v| v.as_str())
            .or_else(|| obj.get("text").and_then(|v| v.as_str()))
            .unwrap_or("")
            .to_string();

        let finish_reason = choice0
            .and_then(|c| c.get("finish_reason"))
            .and_then(|v| v.as_str())
            .map(str::to_string);

        let telemetry = extract_telemetry(obj, latency_ms);
        let model = telemetry
            .as_ref()
            .and_then(|t| t.model.clone())
            .or_else(|| Some(request.model.clone()));
        let opaque_gateway_state = extract_rocky_state(obj);

        Ok(RosetteReply {
            id: obj
                .get("id")
                .or_else(|| obj.get("run_id"))
                .and_then(|v| v.as_str())
                .map(str::to_string),
            content,
            model,
            finish_reason,
            opaque_gateway_state,
            telemetry,
        })
    }

    pub async fn orchestrate(
        &self,
        config: &RosetteGatewayConfig,
        request: &RosetteOrchestrateRequest,
    ) -> Result<RosetteOrchestrateResult, String> {
        let base = normalize_base_url(&config.base_url);
        let headers = build_headers(config)?;
        let merged_state = merge_opaque_state(
            config.opaque_gateway_state.as_ref(),
            request.opaque_gateway_state.as_ref(),
        );

        let (url, body) = match config.flavor {
            RosetteEndpointFlavor::VercelGateway => {
                let mut map = Map::new();
                map.insert("prompt".to_string(), Value::String(request.prompt.clone()));
                if !request.models.is_empty() {
                    map.insert(
                        "models".to_string(),
                        serde_json::to_value(&request.models).map_err(|e| e.to_string())?,
                    );
                }
                if !request.history.is_empty() {
                    map.insert(
                        "history".to_string(),
                        serde_json::to_value(&request.history).map_err(|e| e.to_string())?,
                    );
                }
                if let Some(ghost) = request.ghost_mode {
                    map.insert("ghostMode".to_string(), Value::Bool(ghost));
                }
                if let Some(keys_str) = config.keys_header.as_deref().filter(|s| !s.trim().is_empty()) {
                    if let Ok(parsed_keys) = serde_json::from_str::<Value>(keys_str) {
                        map.insert("providerKeys".to_string(), parsed_keys);
                    }
                }
                if let Some(ref state) = merged_state {
                    if let Some(brk) = state
                        .get("_rocky_breaker")
                        .or_else(|| state.get("breakerState"))
                    {
                        map.insert("breakerState".to_string(), brk.clone());
                    }
                    if let Some(rpm) = state.get("_rocky_rpm").or_else(|| state.get("rpmState")) {
                        map.insert("rpmState".to_string(), rpm.clone());
                    }
                }
                (format!("{}/api/orchestrate", base), Value::Object(map))
            }
            RosetteEndpointFlavor::RosetteServer => {
                let mut map = Map::new();
                map.insert("prompt".to_string(), Value::String(request.prompt.clone()));
                if !request.models.is_empty() {
                    map.insert(
                        "models".to_string(),
                        serde_json::to_value(&request.models).map_err(|e| e.to_string())?,
                    );
                }
                if !request.history.is_empty() {
                    map.insert(
                        "messages".to_string(),
                        serde_json::to_value(&request.history).map_err(|e| e.to_string())?,
                    );
                }
                (format!("{}/v1/runs", base), Value::Object(map))
            }
        };

        let start = std::time::Instant::now();
        let resp = self
            .http
            .post(&url)
            .headers(headers)
            .json(&body)
            .send()
            .await
            .map_err(|e| format!("Rosette orchestrate request failed: {}", e))?;
        let status = resp.status();
        let text = resp
            .text()
            .await
            .map_err(|e| format!("Failed reading Rosette orchestrate response: {}", e))?;
        let latency_ms = start.elapsed().as_millis() as u64;

        let parsed: Value = serde_json::from_str(&text).unwrap_or_else(|_| {
            serde_json::json!({ "error": text })
        });
        if !status.is_success() {
            let err_msg = parsed
                .get("error")
                .and_then(|v| v.as_str())
                .unwrap_or(&text);
            return Err(format!(
                "Rosette orchestrate HTTP {}: {}",
                status.as_u16(),
                err_msg
            ));
        }

        let obj = parsed
            .as_object()
            .ok_or_else(|| "Rosette orchestrate response was not a JSON object".to_string())?;

        let final_output = obj
            .get("finalCode")
            .or_else(|| obj.get("text"))
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .to_string();
        let collaborators = obj
            .get("collaborators")
            .and_then(|v| v.as_array())
            .map(|arr| {
                arr.iter()
                    .filter_map(|v| v.as_str().map(str::to_string))
                    .collect()
            })
            .unwrap_or_default();
        let conversation = obj
            .get("conversation")
            .and_then(|v| v.as_array())
            .cloned()
            .unwrap_or_default();

        Ok(RosetteOrchestrateResult {
            run_id: obj
                .get("run_id")
                .or_else(|| obj.get("id"))
                .and_then(|v| v.as_str())
                .map(str::to_string),
            leader: obj
                .get("leader")
                .or_else(|| obj.get("winning_squad"))
                .and_then(|v| v.as_str())
                .map(str::to_string),
            collaborators,
            final_output,
            conversation,
            opaque_gateway_state: extract_rocky_state(obj),
            telemetry: extract_telemetry(obj, latency_ms),
        })
    }

    pub async fn list_models(
        &self,
        config: &RosetteGatewayConfig,
        provider: Option<&str>,
    ) -> Result<Vec<RosetteModelEntry>, String> {
        let base = normalize_base_url(&config.base_url);
        let headers = build_headers(config)?;

        let resp = match config.flavor {
            RosetteEndpointFlavor::VercelGateway => {
                let url = format!("{}/api/models", base);
                if let Some(prov) = provider.filter(|p| !p.trim().is_empty()) {
                    let mut payload = BTreeMap::new();
                    payload.insert("provider", prov);
                    if let Some(key) = config.api_key.as_deref().filter(|k| !k.trim().is_empty()) {
                        payload.insert("key", key);
                    }
                    self.http.post(&url).headers(headers).json(&payload).send().await
                } else {
                    self.http.get(&url).headers(headers).send().await
                }
            }
            RosetteEndpointFlavor::RosetteServer => {
                let url = format!("{}/v1/models", base);
                self.http.get(&url).headers(headers).send().await
            }
        }
        .map_err(|e| format!("Rosette list_models request failed: {}", e))?;

        let status = resp.status();
        let text = resp
            .text()
            .await
            .map_err(|e| format!("Failed reading Rosette models response: {}", e))?;
        let parsed: Value = serde_json::from_str(&text).unwrap_or_else(|_| {
            serde_json::json!({ "error": text })
        });
        if !status.is_success() {
            let err_msg = parsed
                .get("error")
                .and_then(|v| v.as_str())
                .unwrap_or(&text);
            return Err(format!("Rosette models HTTP {}: {}", status.as_u16(), err_msg));
        }

        let mut models = Vec::new();
        if let Some(configured) = parsed.get("configured").and_then(|v| v.as_array()) {
            for item in configured {
                if let Some(id) = item.get("id").and_then(|v| v.as_str()) {
                    models.push(RosetteModelEntry {
                        id: id.to_string(),
                        name: item.get("name").and_then(|v| v.as_str()).map(str::to_string),
                        provider: item
                            .get("provider")
                            .and_then(|v| v.as_str())
                            .map(str::to_string),
                        owned_by: Some("rosette".to_string()),
                    });
                }
            }
            return Ok(models);
        }

        if let Some(data) = parsed.get("data").and_then(|v| v.as_array()) {
            for item in data {
                if let Some(id) = item.get("id").and_then(|v| v.as_str()) {
                    models.push(RosetteModelEntry {
                        id: id.to_string(),
                        name: item.get("name").and_then(|v| v.as_str()).map(str::to_string),
                        provider: item
                            .get("provider")
                            .and_then(|v| v.as_str())
                            .map(str::to_string),
                        owned_by: item
                            .get("owned_by")
                            .and_then(|v| v.as_str())
                            .map(str::to_string),
                    });
                }
            }
            return Ok(models);
        }

        if let Some(arr) = parsed.get("models").and_then(|v| v.as_array()) {
            for item in arr {
                if let Some(id) = item.as_str() {
                    models.push(RosetteModelEntry {
                        id: id.to_string(),
                        name: None,
                        provider: None,
                        owned_by: None,
                    });
                }
            }
        }
        Ok(models)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::extract::State;
    use axum::http::HeaderMap as AxumHeaderMap;
    use axum::routing::{get, post};
    use axum::{Json, Router};
    use std::sync::{Arc, Mutex};
    use tokio::net::TcpListener;

    #[derive(Default)]
    struct MockState {
        last_headers: Mutex<BTreeMap<String, String>>,
        last_body: Mutex<Option<Value>>,
    }

    async fn spawn_mock_server() -> (String, Arc<MockState>) {
        let state = Arc::new(MockState::default());
        let app = Router::new()
            .route(
                "/api/chat",
                post(
                    |State(st): State<Arc<MockState>>,
                     headers: AxumHeaderMap,
                     Json(body): Json<Value>| async move {
                        let mut map = BTreeMap::new();
                        for (k, v) in headers.iter() {
                            if let Ok(s) = v.to_str() {
                                map.insert(k.as_str().to_lowercase(), s.to_string());
                            }
                        }
                        *st.last_headers.lock().unwrap() = map;
                        *st.last_body.lock().unwrap() = Some(body);
                        Json(serde_json::json!({
                            "id": "chat-vercel-1",
                            "choices": [{
                                "message": { "role": "assistant", "content": "vercel reply" },
                                "finish_reason": "stop"
                            }],
                            "usage": { "prompt_tokens": 11, "completion_tokens": 7, "total_tokens": 18 },
                            "_rocky_telemetry": { "provider": "openai", "model": "gpt-4o", "tokens": 18 },
                            "_rocky_logs": [{ "provider": "OPENAI", "msg": "ok", "type": "success" }],
                            "_rocky_rotation": { "openai": 1 },
                            "_rocky_breaker": { "openai:primary": 0 },
                            "_rocky_rpm": { "openai:primary": [1700000000] },
                            "_rocky_cache": { "hit": false, "savedTokens": 0, "savedCost": 0 },
                            "_rocky_cache_index": { "h1": { "tokens": 18 } },
                            "_rocky_context": { "basePromptTokens": 5, "deltaPromptTokens": 6, "cachedVaultHits": 1 }
                        }))
                    },
                ),
            )
            .route(
                "/api/orchestrate",
                post(
                    |State(st): State<Arc<MockState>>,
                     headers: AxumHeaderMap,
                     Json(body): Json<Value>| async move {
                        let mut map = BTreeMap::new();
                        for (k, v) in headers.iter() {
                            if let Ok(s) = v.to_str() {
                                map.insert(k.as_str().to_lowercase(), s.to_string());
                            }
                        }
                        *st.last_headers.lock().unwrap() = map;
                        *st.last_body.lock().unwrap() = Some(body);
                        Json(serde_json::json!({
                            "leader": "Primary",
                            "collaborators": ["Helper"],
                            "finalCode": "orchestrated output",
                            "conversation": [{ "sender": "Primary", "role": "leader", "content": "orchestrated output" }],
                            "_rocky_logs": [{ "provider": "SYSTEM", "msg": "done", "type": "success" }],
                            "_rocky_breaker": { "openai:Primary": 0 }
                        }))
                    },
                ),
            )
            .route(
                "/api/models",
                get(|| async {
                    Json(serde_json::json!({
                        "object": "list",
                        "data": [{ "id": "primary-openai", "owned_by": "rosette" }],
                        "configured": [{ "id": "primary-openai", "name": "Primary OpenAI", "provider": "openai", "model": "gpt-4o" }]
                    }))
                }),
            )
            .route(
                "/v1/chat/completions",
                post(
                    |State(st): State<Arc<MockState>>,
                     headers: AxumHeaderMap,
                     Json(body): Json<Value>| async move {
                        let mut map = BTreeMap::new();
                        for (k, v) in headers.iter() {
                            if let Ok(s) = v.to_str() {
                                map.insert(k.as_str().to_lowercase(), s.to_string());
                            }
                        }
                        *st.last_headers.lock().unwrap() = map;
                        *st.last_body.lock().unwrap() = Some(body);
                        Json(serde_json::json!({
                            "id": "rs-chat-1",
                            "model": "rosette-default",
                            "choices": [{
                                "message": { "role": "assistant", "content": "server reply" },
                                "finish_reason": "stop"
                            }],
                            "usage": { "prompt_tokens": 5, "completion_tokens": 3, "total_tokens": 8 }
                        }))
                    },
                ),
            )
            .route(
                "/v1/runs",
                post(|| async {
                    Json(serde_json::json!({
                        "run_id": "run-42",
                        "winning_squad": "alpha",
                        "text": "run complete"
                    }))
                }),
            )
            .route(
                "/v1/models",
                get(|| async {
                    Json(serde_json::json!({
                        "object": "list",
                        "data": [{ "id": "rosette-default", "owned_by": "sednium" }]
                    }))
                }),
            )
            .with_state(state.clone());

        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        tokio::spawn(async move {
            axum::serve(listener, app).await.unwrap();
        });
        (format!("http://{}", addr), state)
    }

    #[tokio::test]
    async fn vercel_gateway_headers_and_rocky_state_round_trip() {
        let (base_url, state) = spawn_mock_server().await;
        let client = RosetteGatewayClient::new();

        let mut initial_state = Map::new();
        initial_state.insert(
            "_rocky_rotation".to_string(),
            serde_json::json!({ "openai": 0 }),
        );
        initial_state.insert(
            "waterfallOrder".to_string(),
            serde_json::json!(["openai", "anthropic"]),
        );

        let config = RosetteGatewayConfig {
            flavor: RosetteEndpointFlavor::VercelGateway,
            base_url,
            api_key: None,
            bearer_token: Some("tok-123".to_string()),
            scoped_key: Some("rk_scoped_abc".to_string()),
            keys_header: Some(r#"[{"provider":"openai","key":"sk-test","name":"Primary","model":"gpt-4o"}]"#.to_string()),
            waterfall: Some(true),
            opaque_gateway_state: Some(initial_state),
        };

        let reply = client
            .chat(
                &config,
                &RosetteChatRequest {
                    model: "gpt-4o".to_string(),
                    messages: vec![RosetteChatMessage {
                        role: "user".to_string(),
                        content: "ping".to_string(),
                    }],
                    stream: Some(false),
                    temperature: None,
                    max_tokens: None,
                    opaque_gateway_state: None,
                },
            )
            .await
            .unwrap();

        assert_eq!(reply.content, "vercel reply");
        assert_eq!(reply.telemetry.as_ref().and_then(|t| t.total_tokens), Some(18));

        let hdrs = state.last_headers.lock().unwrap().clone();
        assert_eq!(hdrs.get("authorization").map(String::as_str), Some("Bearer tok-123"));
        assert_eq!(hdrs.get("x-rocky-scoped-key").map(String::as_str), Some("rk_scoped_abc"));
        assert!(hdrs.contains_key("x-rocky-keys"));
        assert_eq!(
            hdrs.get("x-rocky-waterfall").map(String::as_str),
            Some(r#"["openai","anthropic"]"#)
        );

        let body = state.last_body.lock().unwrap().clone().unwrap();
        assert_eq!(body["config"]["rotationIndexes"]["openai"], 0);

        let returned_state = reply.opaque_gateway_state.as_ref().unwrap();
        for key in ROCKY_STATE_KEYS {
            assert!(returned_state.contains_key(*key), "missing {}", key);
        }

        let orch = client
            .orchestrate(
                &config,
                &RosetteOrchestrateRequest {
                    prompt: "build app".to_string(),
                    models: vec!["gpt-4o".to_string()],
                    history: vec![],
                    ghost_mode: Some(false),
                    opaque_gateway_state: reply.opaque_gateway_state.clone(),
                },
            )
            .await
            .unwrap();
        assert_eq!(orch.final_output, "orchestrated output");
        assert_eq!(orch.leader.as_deref(), Some("Primary"));

        let models = client.list_models(&config, None).await.unwrap();
        assert_eq!(models.len(), 1);
        assert_eq!(models[0].id, "primary-openai");
    }

    #[tokio::test]
    async fn rosette_server_endpoints_and_headers() {
        let (base_url, state) = spawn_mock_server().await;
        let client = RosetteGatewayClient::new();
        let config = RosetteGatewayConfig {
            flavor: RosetteEndpointFlavor::RosetteServer,
            base_url,
            api_key: Some("rs-api-key".to_string()),
            bearer_token: Some("rs-bearer".to_string()),
            scoped_key: None,
            keys_header: None,
            waterfall: None,
            opaque_gateway_state: None,
        };

        let reply = client
            .chat(
                &config,
                &RosetteChatRequest {
                    model: "rosette-default".to_string(),
                    messages: vec![RosetteChatMessage {
                        role: "user".to_string(),
                        content: "hello".to_string(),
                    }],
                    stream: Some(false),
                    temperature: Some(0.2),
                    max_tokens: Some(128),
                    opaque_gateway_state: None,
                },
            )
            .await
            .unwrap();
        assert_eq!(reply.content, "server reply");
        assert_eq!(reply.id.as_deref(), Some("rs-chat-1"));

        let hdrs = state.last_headers.lock().unwrap().clone();
        assert_eq!(hdrs.get("authorization").map(String::as_str), Some("Bearer rs-bearer"));
        assert_eq!(hdrs.get("x-api-key").map(String::as_str), Some("rs-api-key"));

        let run = client
            .orchestrate(
                &config,
                &RosetteOrchestrateRequest {
                    prompt: "run task".to_string(),
                    models: vec![],
                    history: vec![],
                    ghost_mode: None,
                    opaque_gateway_state: None,
                },
            )
            .await
            .unwrap();
        assert_eq!(run.run_id.as_deref(), Some("run-42"));
        assert_eq!(run.final_output, "run complete");

        let models = client.list_models(&config, None).await.unwrap();
        assert_eq!(models[0].id, "rosette-default");
    }
}
