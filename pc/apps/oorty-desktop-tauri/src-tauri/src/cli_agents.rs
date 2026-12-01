use serde::Serialize;
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CliAgentInfo {
    pub id: String,
    pub display_name: String,
    pub binary_path: Option<String>,
    pub version: Option<String>,
    pub installed: bool,
    pub status: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CliAgentModelDefinition {
    pub agent_id: String,
    pub model_id: String,
    pub display_name: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub context_window: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub max_output_tokens: Option<u64>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CliAgentStartResult {
    pub success: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub pid: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CliAgentStopResult {
    pub success: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

struct CliAgentConfig {
    id: &'static str,
    display_name: &'static str,
    binary_name: &'static str,
    relative_paths: &'static [&'static str],
    absolute_paths: &'static [&'static str],
}

const KNOWN_AGENTS: &[CliAgentConfig] = &[
    CliAgentConfig {
        id: "antigravity",
        display_name: "Antigravity (Agy)",
        binary_name: "agy",
        relative_paths: &[".gemini/antigravity/bin/agy", ".local/bin/agy"],
        absolute_paths: &[],
    },
    CliAgentConfig {
        id: "claude",
        display_name: "Claude Code",
        binary_name: "claude",
        relative_paths: &[".local/bin/claude", ".claude/bin/claude"],
        absolute_paths: &["/usr/bin/claude", "/usr/local/bin/claude"],
    },
    CliAgentConfig {
        id: "codex",
        display_name: "Codex",
        binary_name: "codex",
        relative_paths: &[".codex/bin/codex", ".local/bin/codex"],
        absolute_paths: &[],
    },
    CliAgentConfig {
        id: "opencode",
        display_name: "OpenCode",
        binary_name: "opencode",
        relative_paths: &[".opencode/bin/opencode", ".local/bin/opencode"],
        absolute_paths: &["/usr/bin/opencode", "/usr/local/bin/opencode"],
    },
    CliAgentConfig {
        id: "commandcode",
        display_name: "CommandCode",
        binary_name: "commandcode",
        relative_paths: &[".commandcode/bin/commandcode", ".local/bin/commandcode"],
        absolute_paths: &[],
    },
    CliAgentConfig {
        id: "pi",
        display_name: "Pi Code",
        binary_name: "pi",
        relative_paths: &[".pi/bin/pi", ".local/bin/pi"],
        absolute_paths: &[],
    },
    CliAgentConfig {
        id: "hermes",
        display_name: "Hermes Agent",
        binary_name: "hermes",
        relative_paths: &[".hermes/bin/hermes", ".local/bin/hermes"],
        absolute_paths: &[],
    },
    CliAgentConfig {
        id: "cursor",
        display_name: "Cursor CLI",
        binary_name: "cursor",
        relative_paths: &[".local/bin/cursor"],
        absolute_paths: &["/usr/bin/cursor"],
    },
    CliAgentConfig {
        id: "gemini",
        display_name: "Gemini CLI",
        binary_name: "gemini",
        relative_paths: &[".local/bin/gemini"],
        absolute_paths: &[],
    },
    CliAgentConfig {
        id: "aider",
        display_name: "Aider",
        binary_name: "aider",
        relative_paths: &[".local/bin/aider"],
        absolute_paths: &[],
    },
];

const AGENT_CACHE_TTL: Duration = Duration::from_secs(30);
const AGENT_PROBE_DEADLINE: Duration = Duration::from_millis(1200);

async fn is_process_running_system_wide_async(binary_name: &str) -> bool {
    #[cfg(unix)]
    {
        let mut cmd = tokio::process::Command::new("pgrep");
        cmd.arg("-x")
            .arg(binary_name)
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .kill_on_drop(true);
        tokio::time::timeout(AGENT_PROBE_DEADLINE, cmd.status())
            .await
            .ok()
            .and_then(|res| res.ok())
            .map(|status| status.success())
            .unwrap_or(false)
    }
    #[cfg(windows)]
    {
        let mut cmd = tokio::process::Command::new("tasklist");
        cmd.args(["/FI", &format!("IMAGENAME eq {}.exe", binary_name)])
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .kill_on_drop(true);
        tokio::time::timeout(AGENT_PROBE_DEADLINE, cmd.output())
            .await
            .ok()
            .and_then(|res| res.ok())
            .map(|out| {
                let text = String::from_utf8_lossy(&out.stdout);
                text.contains(&format!("{}.exe", binary_name))
            })
            .unwrap_or(false)
    }
}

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

fn find_agent_binary(config: &CliAgentConfig) -> Option<PathBuf> {
    let home = user_home_dir().ok()?;
    for relative in config.relative_paths {
        let candidate = home.join(relative);
        if candidate.is_file() {
            return Some(candidate);
        }
    }
    for absolute in config.absolute_paths {
        let candidate = Path::new(absolute);
        if candidate.is_file() {
            return Some(candidate.to_path_buf());
        }
    }

    let path_var = std::env::var("PATH").unwrap_or_default();
    let separator = if cfg!(windows) { ';' } else { ':' };
    for directory in path_var.split(separator).filter(|entry| !entry.is_empty()) {
        let candidate = Path::new(directory).join(config.binary_name);
        if candidate.is_file() {
            return Some(candidate);
        }
        if cfg!(windows) {
            for extension in [".exe", ".cmd", ".bat"] {
                let candidate = Path::new(directory).join(format!("{}{}", config.binary_name, extension));
                if candidate.is_file() {
                    return Some(candidate);
                }
            }
        }
    }
    None
}

async fn probe_version_async(binary: &Path) -> Option<String> {
    let mut cmd = tokio::process::Command::new(binary);
    cmd.arg("--version")
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .kill_on_drop(true);
    let child = cmd.spawn().ok()?;
    let output = tokio::time::timeout(AGENT_PROBE_DEADLINE, child.wait_with_output())
        .await
        .ok()?
        .ok()?;
    if !output.status.success() {
        return None;
    }
    let stdout = String::from_utf8_lossy(&output.stdout);
    stdout
        .lines()
        .next()
        .map(str::trim)
        .filter(|line| !line.is_empty())
        .map(str::to_string)
}

pub struct CliAgentManager {
    running: Mutex<HashMap<String, Arc<Mutex<Child>>>>,
    cache: Mutex<Option<(Instant, Vec<CliAgentInfo>)>>,
}

impl Default for CliAgentManager {
    fn default() -> Self {
        Self::new()
    }
}

impl CliAgentManager {
    pub fn new() -> Self {
        Self {
            running: Mutex::new(HashMap::new()),
            cache: Mutex::new(None),
        }
    }

    fn running_entry(&self, agent_id: &str) -> Option<Arc<Mutex<Child>>> {
        let mut running = self.running.lock().unwrap();
        let child = running.get(agent_id).cloned()?;
        let exited = {
            let mut guard = child.lock().unwrap();
            matches!(guard.try_wait(), Ok(Some(_)))
        };
        if exited {
            running.remove(agent_id);
            return None;
        }
        Some(child)
    }

    pub async fn detect_installed_agents(&self) -> Vec<CliAgentInfo> {
        {
            let cache_guard = self.cache.lock().unwrap();
            if let Some((cached_at, cached)) = cache_guard.as_ref() {
                if cached_at.elapsed() < AGENT_CACHE_TTL {
                    return cached
                        .iter()
                        .map(|agent| {
                            let mut entry = agent.clone();
                            if entry.installed && self.running_entry(&entry.id).is_some() {
                                entry.status = "active".to_string();
                            }
                            entry
                        })
                        .collect();
                }
            }
        }

        let mut handles = Vec::with_capacity(KNOWN_AGENTS.len());
        for (idx, config) in KNOWN_AGENTS.iter().enumerate() {
            let local_running = self.running_entry(config.id).is_some();
            handles.push(tokio::spawn(async move {
                let binary = tokio::task::spawn_blocking(move || find_agent_binary(config))
                    .await
                    .ok()
                    .flatten();
                let info = match binary {
                    Some(binary) => {
                        let binary_path = binary.to_string_lossy().to_string();
                        let (version, sys_running) = tokio::time::timeout(
                            AGENT_PROBE_DEADLINE,
                            async {
                                tokio::join!(
                                    probe_version_async(&binary),
                                    async {
                                        if local_running {
                                            true
                                        } else {
                                            is_process_running_system_wide_async(config.binary_name)
                                                .await
                                        }
                                    }
                                )
                            },
                        )
                        .await
                        .unwrap_or((None, local_running));
                        let is_running = local_running || sys_running;
                        CliAgentInfo {
                            id: config.id.to_string(),
                            display_name: config.display_name.to_string(),
                            version,
                            binary_path: Some(binary_path),
                            installed: true,
                            status: if is_running { "active" } else { "idle" }.to_string(),
                        }
                    }
                    None => CliAgentInfo {
                        id: config.id.to_string(),
                        display_name: config.display_name.to_string(),
                        binary_path: None,
                        version: None,
                        installed: false,
                        status: "not-installed".to_string(),
                    },
                };
                (idx, info)
            }));
        }

        let mut results: Vec<(usize, CliAgentInfo)> = Vec::with_capacity(handles.len());
        for handle in handles {
            if let Ok(item) = handle.await {
                results.push(item);
            }
        }
        results.sort_by_key(|(idx, _)| *idx);
        let agents: Vec<CliAgentInfo> = results.into_iter().map(|(_, info)| info).collect();

        *self.cache.lock().unwrap() = Some((Instant::now(), agents.clone()));
        agents
    }

    pub fn start_background_agent(
        &self,
        agent_id: &str,
        args: Option<Vec<String>>,
    ) -> CliAgentStartResult {
        if let Some(child) = self.running_entry(agent_id) {
            let pid = child.lock().unwrap().id();
            return CliAgentStartResult {
                success: false,
                pid: Some(pid),
                error: Some(format!("Agent {} is already running", agent_id)),
            };
        }

        let Some(config) = KNOWN_AGENTS.iter().find(|config| config.id == agent_id) else {
            return CliAgentStartResult {
                success: false,
                pid: None,
                error: Some(format!("Unknown agent ID: {}", agent_id)),
            };
        };
        let Some(binary) = find_agent_binary(config) else {
            return CliAgentStartResult {
                success: false,
                pid: None,
                error: Some(format!("Agent {} is not installed", agent_id)),
            };
        };

        let mut command = Command::new(binary);
        if let Some(args) = args {
            command.args(args);
        }
        let child = match command
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .spawn()
        {
            Ok(child) => child,
            Err(error) => {
                return CliAgentStartResult {
                    success: false,
                    pid: None,
                    error: Some(error.to_string()),
                };
            }
        };

        let pid = child.id();
        self.running
            .lock()
            .unwrap()
            .insert(agent_id.to_string(), Arc::new(Mutex::new(child)));
        *self.cache.lock().unwrap() = None;

        CliAgentStartResult {
            success: true,
            pid: Some(pid),
            error: None,
        }
    }

    pub fn stop_background_agent(&self, agent_id: &str) -> CliAgentStopResult {
        let child = self.running.lock().unwrap().remove(agent_id);
        let Some(child) = child else {
            return CliAgentStopResult {
                success: false,
                error: Some(format!("Agent {} is not running", agent_id)),
            };
        };

        let kill_result = {
            let mut guard = child.lock().unwrap();
            guard.kill()
        };
        match kill_result {
            Ok(()) => {
                let _ = child.lock().unwrap().wait();
                *self.cache.lock().unwrap() = None;
                CliAgentStopResult {
                    success: true,
                    error: None,
                }
            }
            Err(error) => CliAgentStopResult {
                success: false,
                error: Some(error.to_string()),
            },
        }
    }

    pub async fn get_models(&self) -> Vec<CliAgentModelDefinition> {
        let installed: Vec<String> = self
            .detect_installed_agents()
            .await
            .into_iter()
            .filter(|agent| agent.installed)
            .map(|agent| agent.id)
            .collect();
        let mut models = Vec::new();
        for agent_id in installed {
            models.extend(static_models(&agent_id));
        }
        models
    }
}

fn model(
    agent_id: &str,
    model_id: &str,
    display_name: &str,
    context_window: u64,
    max_output_tokens: u64,
) -> CliAgentModelDefinition {
    CliAgentModelDefinition {
        agent_id: agent_id.to_string(),
        model_id: model_id.to_string(),
        display_name: display_name.to_string(),
        context_window: Some(context_window),
        max_output_tokens: Some(max_output_tokens),
    }
}

fn static_models(agent_id: &str) -> Vec<CliAgentModelDefinition> {
    match agent_id {
        "opencode" => vec![
            model(
                "opencode",
                "opencode/claude-3-7-sonnet",
                "Claude 3.7 Sonnet (OpenCode)",
                200_000,
                64_000,
            ),
            model(
                "opencode",
                "opencode/claude-3-5-sonnet",
                "Claude 3.5 Sonnet (OpenCode)",
                200_000,
                8_192,
            ),
            model(
                "opencode",
                "opencode/gpt-4o",
                "GPT-4o (OpenCode)",
                128_000,
                16_384,
            ),
            model(
                "opencode",
                "opencode/deepseek-r1",
                "DeepSeek R1 (OpenCode)",
                128_000,
                16_384,
            ),
        ],
        "claude" => vec![
            model(
                "claude",
                "claude/claude-3-7-sonnet",
                "Claude 3.7 Sonnet (Claude Code)",
                200_000,
                64_000,
            ),
            model(
                "claude",
                "claude/claude-3-5-sonnet",
                "Claude 3.5 Sonnet (Claude Code)",
                200_000,
                8_192,
            ),
            model(
                "claude",
                "claude/claude-3-5-haiku",
                "Claude 3.5 Haiku (Claude Code)",
                200_000,
                8_192,
            ),
        ],
        "commandcode" => vec![
            model(
                "commandcode",
                "commandcode/command-r-plus",
                "Cohere Command R+ (CommandCode)",
                128_000,
                4_096,
            ),
            model(
                "commandcode",
                "commandcode/command-r",
                "Cohere Command R (CommandCode)",
                128_000,
                4_096,
            ),
        ],
        "antigravity" => vec![
            model(
                "antigravity",
                "antigravity/gemini-2.5-pro",
                "Gemini 2.5 Pro (Antigravity)",
                1_000_000,
                65_536,
            ),
            model(
                "antigravity",
                "antigravity/gemini-2.5-flash",
                "Gemini 2.5 Flash (Antigravity)",
                1_000_000,
                65_536,
            ),
            model(
                "antigravity",
                "antigravity/gemini-2.0-flash",
                "Gemini 2.0 Flash (Antigravity)",
                1_000_000,
                8_192,
            ),
            model(
                "antigravity",
                "antigravity/claude-3-7-sonnet",
                "Claude 3.7 Sonnet (Antigravity)",
                200_000,
                64_000,
            ),
        ],
        _ => Vec::new(),
    }
}
