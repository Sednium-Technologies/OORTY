use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};
use std::fs;
use std::path::{Path, PathBuf};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SettingsDirectoryLocation {
    pub source: String,
    pub scope: String,
    pub directory_path: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub project_path: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NativeMcpFileReference {
    pub format: String,
    pub file_path: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NativeMcpServerRecord {
    pub source: String,
    pub scope: String,
    pub name: String,
    pub config: Value,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub enabled: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub project_path: Option<String>,
    pub location: SettingsDirectoryLocation,
    pub file: NativeMcpFileReference,
}

#[derive(Debug, Clone, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct LoadMcpRequest {
    #[serde(default)]
    pub workspace_path: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LoadMcpResult {
    pub servers: Vec<NativeMcpServerRecord>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveMcpRequest {
    pub action: String,
    pub source: String,
    pub name: String,
    #[serde(default)]
    pub config: Option<Value>,
    #[serde(default)]
    pub enabled: Option<bool>,
    #[serde(default)]
    pub project_path: Option<String>,
    #[serde(default)]
    pub location: Option<SettingsDirectoryLocation>,
}

#[derive(Debug, Clone, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct MigrateLegacyMcpRequest {
    #[serde(default)]
    pub legacy_storage_dir: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MigrateLegacyMcpResult {
    pub servers: Map<String, Value>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub source_path: Option<String>,
    pub total_count: usize,
    pub imported_count: usize,
    pub skipped_count: usize,
}

struct McpDescriptor {
    source: &'static str,
    directory_source: &'static str,
    user_segments: &'static [&'static str],
    workspace_segments: &'static [&'static str],
    file_name: &'static str,
    config_key: &'static str,
}

const OORTY_DESCRIPTOR: McpDescriptor = McpDescriptor {
    source: "oortyagentmcp",
    directory_source: "oorty",
    user_segments: &[".zcode", "cli"],
    workspace_segments: &[".zcode"],
    file_name: "config.json",
    config_key: "mcp.servers",
};

const AGENTS_DESCRIPTOR: McpDescriptor = McpDescriptor {
    source: "oortyagentmcp",
    directory_source: "agents",
    user_segments: &[".agents"],
    workspace_segments: &[".agents"],
    file_name: "mcp.json",
    config_key: "mcpServers",
};

fn user_home_dir() -> Result<PathBuf, String> {
    if let Ok(home) = std::env::var("HOME") {
        if !home.trim().is_empty() {
            return Ok(PathBuf::from(home));
        }
    }
    if let Ok(home) = std::env::var("USERPROFILE") {
        if !home.trim().is_empty() {
            return Ok(PathBuf::from(home));
        }
    }
    oorty_core::get_home_dir().ok_or_else(|| "Unable to resolve user home directory".to_string())
}

fn is_record(value: &Value) -> bool {
    value.is_object()
}

fn normalize_server_map(value: Option<&Value>) -> Map<String, Value> {
    let Some(value) = value else {
        return Map::new();
    };
    let Some(map) = value.as_object() else {
        return Map::new();
    };
    map.iter()
        .filter(|(_, item)| is_record(item))
        .map(|(key, item)| (key.clone(), item.clone()))
        .collect()
}

fn config_path(
    descriptor: &McpDescriptor,
    scope: &str,
    workspace_path: Option<&str>,
) -> Result<PathBuf, String> {
    let base = if scope == "workspace" {
        PathBuf::from(
            workspace_path.ok_or_else(|| "Missing workspace path for MCP config".to_string())?,
        )
    } else {
        user_home_dir()?
    };
    let segments = if scope == "workspace" {
        descriptor.workspace_segments
    } else {
        descriptor.user_segments
    };
    let mut path = base;
    for segment in segments {
        path.push(segment);
    }
    path.push(descriptor.file_name);
    Ok(path)
}

fn read_server_map_from_json(parsed: &Value, config_key: &str) -> Map<String, Value> {
    if config_key == "mcp.servers" {
        let Some(mcp) = parsed.get("mcp") else {
            return Map::new();
        };
        normalize_server_map(mcp.get("servers"))
    } else {
        normalize_server_map(parsed.get(config_key))
    }
}

fn write_server_map_to_json(
    current: &Value,
    config_key: &str,
    servers: &Map<String, Value>,
) -> Value {
    let mut root = match current {
        Value::Object(map) => map.clone(),
        _ => Map::new(),
    };

    if config_key == "mcp.servers" {
        let mut mcp = root
            .get("mcp")
            .and_then(Value::as_object)
            .cloned()
            .unwrap_or_default();
        mcp.insert("servers".to_string(), Value::Object(servers.clone()));
        root.insert("mcp".to_string(), Value::Object(mcp));
    } else {
        root.insert(config_key.to_string(), Value::Object(servers.clone()));
    }

    Value::Object(root)
}

fn read_server_enabled(config: &Value) -> bool {
    config.get("enabled") != Some(&Value::Bool(false))
}

fn set_server_enabled(config: &Value, enabled: bool) -> Value {
    let mut map = config.as_object().cloned().unwrap_or_default();
    map.remove("enable");
    map.remove("enabled");
    if !enabled {
        map.insert("enabled".to_string(), Value::Bool(false));
    }
    Value::Object(map)
}

fn migrate_legacy_enable_flag(
    servers: &Map<String, Value>,
) -> (Map<String, Value>, bool) {
    let mut changed = false;
    let mut migrated = Map::new();

    for (name, config) in servers {
        if !config.is_object() || !config.as_object().is_some_and(|map| map.contains_key("enable"))
        {
            migrated.insert(name.clone(), config.clone());
            continue;
        }
        changed = true;
        let legacy_disabled = config.get("enable") == Some(&Value::Bool(false));
        let enabled_disabled = config.get("enabled") == Some(&Value::Bool(false));
        migrated.insert(
            name.clone(),
            set_server_enabled(config, !(legacy_disabled || enabled_disabled)),
        );
    }

    (migrated, changed)
}

fn write_text_atomic(file_path: &Path, content: &str) -> Result<(), String> {
    if let Some(parent) = file_path.parent() {
        fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    let tmp_path = file_path.with_extension(format!(
        "tmp-{}-{}",
        std::process::id(),
        uuid::Uuid::new_v4()
    ));
    fs::write(&tmp_path, content).map_err(|e| e.to_string())?;
    if let Err(error) = fs::rename(&tmp_path, file_path) {
        let _ = fs::remove_file(&tmp_path);
        return Err(error.to_string());
    }
    Ok(())
}

fn read_directory_servers_from_file(
    descriptor: &McpDescriptor,
    scope: &str,
    workspace_path: Option<&str>,
) -> Result<Vec<NativeMcpServerRecord>, String> {
    let file_path = config_path(descriptor, scope, workspace_path)?;
    let raw = match fs::read_to_string(&file_path) {
        Ok(raw) => raw,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(Vec::new()),
        Err(error) => return Err(error.to_string()),
    };
    let parsed: Value = serde_json::from_str(&raw).map_err(|e| {
        format!(
            "Failed to parse MCP config '{}': {}",
            file_path.to_string_lossy(),
            e
        )
    })?;

    let (server_map, changed) =
        migrate_legacy_enable_flag(&read_server_map_from_json(&parsed, descriptor.config_key));

    if changed {
        let next = write_server_map_to_json(&parsed, descriptor.config_key, &server_map);
        if let Ok(serialized) = serde_json::to_string_pretty(&next) {
            let _ = write_text_atomic(&file_path, &(serialized + "\n"));
        }
    }

    let location = SettingsDirectoryLocation {
        source: descriptor.directory_source.to_string(),
        scope: if scope == "workspace" {
            "project".to_string()
        } else {
            "user".to_string()
        },
        directory_path: file_path
            .parent()
            .map(|parent| parent.to_string_lossy().to_string())
            .unwrap_or_default(),
        project_path: workspace_path.map(str::to_string),
    };

    Ok(server_map
        .into_iter()
        .map(|(name, config)| NativeMcpServerRecord {
            source: descriptor.source.to_string(),
            scope: scope.to_string(),
            name,
            enabled: Some(read_server_enabled(&config)),
            config,
            project_path: workspace_path.map(str::to_string),
            location: location.clone(),
            file: NativeMcpFileReference {
                format: "json".to_string(),
                file_path: file_path.to_string_lossy().to_string(),
            },
        })
        .collect())
}

fn read_preferred_servers(
    scope: &str,
    workspace_path: Option<&str>,
) -> Result<Vec<NativeMcpServerRecord>, String> {
    let oorty_servers = read_directory_servers_from_file(&OORTY_DESCRIPTOR, scope, workspace_path)?;
    if !oorty_servers.is_empty() {
        return Ok(oorty_servers);
    }
    read_directory_servers_from_file(&AGENTS_DESCRIPTOR, scope, workspace_path)
}

pub fn load_from_user_directory(request: LoadMcpRequest) -> Result<LoadMcpResult, String> {
    let mut servers = Vec::new();
    if let Some(workspace_path) = request.workspace_path.as_deref() {
        servers.extend(read_preferred_servers("workspace", Some(workspace_path))?);
    }
    servers.extend(read_preferred_servers("user", None)?);
    Ok(LoadMcpResult { servers })
}

fn descriptor_by_source(source: &str) -> Result<&'static McpDescriptor, String> {
    match source {
        "oorty" => Ok(&OORTY_DESCRIPTOR),
        "agents" => Ok(&AGENTS_DESCRIPTOR),
        other => Err(format!("Unsupported MCP settings directory source: {}", other)),
    }
}

fn remove_legacy_enabled_override(
    config: &Value,
    location: &SettingsDirectoryLocation,
    name: &str,
) -> (Value, bool) {
    let mut root = match config {
        Value::Object(map) => map.clone(),
        _ => return (config.clone(), false),
    };
    let Some(mcp) = root.get("mcp").and_then(Value::as_object).cloned() else {
        return (config.clone(), false);
    };
    let Some(path_config) = mcp.get(&location.directory_path).and_then(Value::as_object).cloned()
    else {
        return (config.clone(), false);
    };
    if !path_config.contains_key(name) {
        return (config.clone(), false);
    }

    let mut mcp = mcp;
    let mut path_config = path_config;
    path_config.remove(name);
    if path_config.is_empty() {
        mcp.remove(&location.directory_path);
    } else {
        mcp.insert(location.directory_path.clone(), Value::Object(path_config));
    }
    root.insert("mcp".to_string(), Value::Object(mcp));
    (Value::Object(root), true)
}

fn cleanup_legacy_enabled_override(
    location: &SettingsDirectoryLocation,
    name: &str,
) -> Result<(), String> {
    let user_file = config_path(&OORTY_DESCRIPTOR, "user", None)?;
    let raw = match fs::read_to_string(&user_file) {
        Ok(raw) => raw,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(()),
        Err(error) => return Err(error.to_string()),
    };
    let parsed: Value = serde_json::from_str(&raw).map_err(|e| e.to_string())?;
    let (next, changed) = remove_legacy_enabled_override(&parsed, location, name);
    if changed {
        let serialized = serde_json::to_string_pretty(&next).map_err(|e| e.to_string())?;
        write_text_atomic(&user_file, &(serialized + "\n"))?;
    }
    Ok(())
}

fn write_server_enabled_to_file(
    descriptor: &McpDescriptor,
    location: &SettingsDirectoryLocation,
    name: &str,
    enabled: bool,
) -> Result<(), String> {
    let scope = if location.scope == "project" {
        "workspace"
    } else {
        "user"
    };
    let workspace_path = if scope == "workspace" {
        location.project_path.as_deref()
    } else {
        None
    };
    let file_path = config_path(descriptor, scope, workspace_path)?;
    let current = match fs::read_to_string(&file_path) {
        Ok(raw) => serde_json::from_str::<Value>(&raw).map_err(|e| e.to_string())?,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Value::Object(Map::new()),
        Err(error) => return Err(error.to_string()),
    };
    let server_map = read_server_map_from_json(&current, descriptor.config_key);
    let Some(current_server) = server_map.get(name) else {
        return Ok(());
    };
    let mut next_servers = server_map.clone();
    next_servers.insert(name.to_string(), set_server_enabled(current_server, enabled));
    let mut next = write_server_map_to_json(&current, descriptor.config_key, &next_servers);
    let (cleaned, changed) = remove_legacy_enabled_override(&next, location, name);
    if changed {
        next = cleaned;
    }
    let serialized = serde_json::to_string_pretty(&next).map_err(|e| e.to_string())?;
    write_text_atomic(&file_path, &(serialized + "\n"))
}

pub fn save_to_user_directory(payload: SaveMcpRequest) -> Result<(), String> {
    if payload.action == "set-enabled" {
        let enabled = payload
            .enabled
            .ok_or_else(|| "Missing enabled value for MCP set-enabled action".to_string())?;
        let scope = if payload.project_path.is_some() {
            "workspace"
        } else {
            "user"
        };
        let location = payload.location.clone().unwrap_or_else(|| {
            let file_path = config_path(&OORTY_DESCRIPTOR, scope, payload.project_path.as_deref())
                .unwrap_or_default();
            SettingsDirectoryLocation {
                source: OORTY_DESCRIPTOR.directory_source.to_string(),
                scope: if scope == "workspace" {
                    "project".to_string()
                } else {
                    "user".to_string()
                },
                directory_path: file_path
                    .parent()
                    .map(|parent| parent.to_string_lossy().to_string())
                    .unwrap_or_default(),
                project_path: payload.project_path.clone(),
            }
        });
        let descriptor = descriptor_by_source(&location.source)?;
        write_server_enabled_to_file(descriptor, &location, &payload.name, enabled)?;
        cleanup_legacy_enabled_override(&location, &payload.name)?;
        return Ok(());
    }

    let scope = if payload.project_path.is_some() {
        "workspace"
    } else {
        "user"
    };
    let existing = read_directory_servers_from_file(
        &OORTY_DESCRIPTOR,
        scope,
        payload.project_path.as_deref(),
    )?;
    let mut next_servers: Map<String, Value> = existing
        .into_iter()
        .map(|server| (server.name, server.config))
        .collect();

    if payload.action == "upsert" {
        let config = payload
            .config
            .ok_or_else(|| "Missing MCP config for upsert action".to_string())?;
        next_servers.insert(payload.name, config);
    } else {
        next_servers.remove(&payload.name);
    }

    let file_path = config_path(&OORTY_DESCRIPTOR, scope, payload.project_path.as_deref())?;
    let current = match fs::read_to_string(&file_path) {
        Ok(raw) => serde_json::from_str::<Value>(&raw).map_err(|e| e.to_string())?,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Value::Object(Map::new()),
        Err(error) => return Err(error.to_string()),
    };
    let next = write_server_map_to_json(&current, OORTY_DESCRIPTOR.config_key, &next_servers);
    let serialized = serde_json::to_string_pretty(&next).map_err(|e| e.to_string())?;
    write_text_atomic(&file_path, &(serialized + "\n"))
}

fn extract_balanced_json(text: &str, start_index: usize) -> Option<String> {
    let bytes = text.as_bytes();
    let mut depth = 0i32;
    let mut in_string = false;
    let mut escaped = false;

    for index in start_index..bytes.len() {
        let ch = bytes[index] as char;
        if in_string {
            if escaped {
                escaped = false;
            } else if ch == '\\' {
                escaped = true;
            } else if ch == '"' {
                in_string = false;
            }
            continue;
        }
        if ch == '"' {
            in_string = true;
        } else if ch == '{' {
            depth += 1;
        } else if ch == '}' {
            depth -= 1;
            if depth == 0 {
                return Some(text[start_index..=index].to_string());
            }
        }
    }
    None
}

fn legacy_servers_from_value(value: &Value) -> Option<Map<String, Value>> {
    let mcp = value.get("mcp")?;
    if !mcp.is_object() || !mcp.as_object()?.contains_key("mcpServers") {
        return None;
    }
    Some(normalize_server_map(mcp.get("mcpServers")))
}

fn read_legacy_store_json(path: &Path) -> Option<MigrateLegacyMcpResult> {
    let raw = fs::read_to_string(path).ok()?;
    let store_root: Value = serde_json::from_str(&raw).ok()?;
    let mcp_storage_raw = store_root.get("mcp-storage")?.as_str()?;
    let mcp_storage: Value = serde_json::from_str(mcp_storage_raw).ok()?;
    let servers = legacy_servers_from_value(mcp_storage.get("state")?.get("config")?)?;
    if servers.is_empty() {
        return None;
    }
    Some(MigrateLegacyMcpResult {
        total_count: servers.len(),
        servers,
        source_path: Some(path.to_string_lossy().to_string()),
        imported_count: 0,
        skipped_count: 0,
    })
}

fn extract_legacy_from_text(text: &str) -> Option<Map<String, Value>> {
    let mut search_start = 0usize;
    while search_start < text.len() {
        let key_index = text[search_start..].find("mcp-config")? + search_start;
        let json_start = text[key_index..].find('{')? + key_index;
        if let Some(json_text) = extract_balanced_json(text, json_start) {
            if let Ok(parsed) = serde_json::from_str::<Value>(&json_text) {
                if let Some(servers) = legacy_servers_from_value(&parsed) {
                    return Some(servers);
                }
            }
        }
        search_start = key_index + "mcp-config".len();
    }
    None
}

fn read_legacy_leveldb_dir(path: &Path) -> Option<MigrateLegacyMcpResult> {
    let mut entries: Vec<PathBuf> = fs::read_dir(path)
        .ok()?
        .filter_map(Result::ok)
        .map(|entry| entry.path())
        .filter(|candidate| {
            candidate.is_file()
                && candidate
                    .extension()
                    .and_then(|ext| ext.to_str())
                    .map(|ext| matches!(ext.to_ascii_lowercase().as_str(), "ldb" | "log"))
                    .unwrap_or(false)
        })
        .collect();
    entries.sort();
    entries.reverse();

    for entry in entries {
        let Ok(raw) = fs::read(&entry) else {
            continue;
        };
        let text: String = raw.iter().map(|byte| *byte as char).collect();
        if let Some(servers) = extract_legacy_from_text(&text) {
            return Some(MigrateLegacyMcpResult {
                total_count: servers.len(),
                servers,
                source_path: Some(entry.to_string_lossy().to_string()),
                imported_count: 0,
                skipped_count: 0,
            });
        }
    }
    None
}

fn legacy_storage_candidates(request: &MigrateLegacyMcpRequest) -> Vec<PathBuf> {
    let mut candidates = Vec::new();
    if let Some(dir) = request.legacy_storage_dir.as_ref() {
        candidates.push(PathBuf::from(dir));
    }

    let home = user_home_dir().unwrap_or_else(|_| PathBuf::from("."));
    let local_app_data = std::env::var("LOCALAPPDATA")
        .map(PathBuf::from)
        .unwrap_or_else(|_| home.join("AppData").join("Local"));
    let app_data = std::env::var("APPDATA")
        .map(PathBuf::from)
        .unwrap_or_else(|_| home.join("AppData").join("Roaming"));

    candidates.push(app_data.join("ai.z.zcode").join("store.json"));

    for base in [
        local_app_data
            .join("ai.z.work")
            .join("EBWebView")
            .join("Default")
            .join("Local Storage")
            .join("leveldb"),
        app_data
            .join("Oorty")
            .join("Local Storage")
            .join("leveldb"),
        app_data
            .join("Oorty")
            .join("Partitions")
            .join("oorty-embedded-browser")
            .join("Local Storage")
            .join("leveldb"),
        app_data
            .join("Oorty Dev")
            .join("Local Storage")
            .join("leveldb"),
        app_data
            .join("Oorty Dev")
            .join("Partitions")
            .join("oorty-embedded-browser")
            .join("Local Storage")
            .join("leveldb"),
    ] {
        candidates.push(base);
    }

    candidates
}

pub fn migrate_legacy_common_mcp(
    request: MigrateLegacyMcpRequest,
) -> Result<MigrateLegacyMcpResult, String> {
    for candidate in legacy_storage_candidates(&request) {
        let result = if candidate
            .file_name()
            .and_then(|name| name.to_str())
            .map(|name| name == "store.json")
            .unwrap_or(false)
        {
            read_legacy_store_json(&candidate)
        } else {
            read_legacy_leveldb_dir(&candidate)
        };
        if let Some(result) = result {
            return Ok(result);
        }
    }

    Ok(MigrateLegacyMcpResult {
        servers: Map::new(),
        source_path: None,
        total_count: 0,
        imported_count: 0,
        skipped_count: 0,
    })
}
