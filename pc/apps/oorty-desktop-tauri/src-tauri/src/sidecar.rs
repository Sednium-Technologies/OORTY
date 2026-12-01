use serde::{Deserialize, Serialize};
use std::net::TcpListener;
use std::path::PathBuf;
use std::process::{Child, Command, Stdio};
use std::sync::{Arc, Mutex};
use std::time::Duration;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SidecarInfo {
    pub port: u16,
    pub token: String,
    pub http_url: String,
    pub ws_url: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SidecarReadyInfo {
    pub port: u16,
    pub token: String,
    pub http_url: String,
    pub ws_url: String,
    pub capability: String,
}

pub struct SidecarManager {
    info: Mutex<Option<SidecarInfo>>,
    child: Arc<Mutex<Option<Child>>>,
    startup_lock: tokio::sync::Mutex<()>,
}

impl Default for SidecarManager {
    fn default() -> Self {
        Self::new()
    }
}

impl SidecarManager {
    fn spawn_process() -> Result<(SidecarInfo, Child), String> {
        // 1. Allocate an ephemeral free port on loopback
        let port = {
            let listener = TcpListener::bind("127.0.0.1:0")
                .map_err(|e| format!("Failed to bind loopback ephemeral port: {}", e))?;
            listener
                .local_addr()
                .map_err(|e| format!("Failed to get local address: {}", e))?
                .port()
        };

        // 2. Generate a secure cryptographic token for IPC authentication
        let token = uuid::Uuid::new_v4().to_string();

        // 3. Resolve server script entry and node binary
        let script_path = Self::find_server_script()?;
        let node_bin = Self::find_node_binary()?;

        println!("[Oorty Sidecar] Spawning Node sidecar using: {:?} with script {:?}", node_bin, script_path);
        println!("[Oorty Sidecar] Assigned port: {}", port);

        // 4. Spawn child process with process group isolation
        let mut cmd = Command::new(&node_bin);
        cmd.arg(&script_path)
            .env("PORT", port.to_string())
            .env("OORTY_SERVER_HOST", "127.0.0.1")
            .env("HOST", "127.0.0.1")
            .env("OORTY_SERVER_AUTH_TOKEN", &token)
            .env("OORTY_SERVER_TOKEN", &token)
            .stdin(Stdio::null())
            .stdout(Stdio::null());

        let log_file = std::fs::OpenOptions::new()
            .create(true)
            .append(true)
            .open("/tmp/oorty-sidecar.log");
        if let Ok(file) = log_file {
            cmd.stderr(file);
        } else {
            cmd.stderr(Stdio::null());
        }

        let monorepo_nm = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../../node_modules");
        if monorepo_nm.exists() {
            let existing_node_path = std::env::var("NODE_PATH").unwrap_or_default();
            let new_node_path = if existing_node_path.is_empty() {
                monorepo_nm.to_string_lossy().to_string()
            } else {
                format!("{}:{}", monorepo_nm.to_string_lossy(), existing_node_path)
            };
            cmd.env("NODE_PATH", new_node_path);
        }

        if let Ok(ws) = std::env::var("OORTY_SERVER_WORKSPACE") {
            cmd.env("OORTY_SERVER_WORKSPACE", ws);
        }

        let monorepo_root = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../../");
        if monorepo_root.exists() {
            cmd.current_dir(&monorepo_root);
        }

        if let Ok(agent_cmd) = std::env::var("OORTY_AGENT_SERVER_COMMAND") {
            cmd.env("OORTY_AGENT_SERVER_COMMAND", agent_cmd);
            if let Ok(agent_args) = std::env::var("OORTY_AGENT_SERVER_ARGS_JSON") {
                cmd.env("OORTY_AGENT_SERVER_ARGS_JSON", agent_args);
            }
        } else if let Some(agent_script) = Self::find_agent_script() {
            cmd.env("OORTY_AGENT_SERVER_COMMAND", &node_bin);
            let args = vec![
                agent_script.to_string_lossy().to_string(),
                "app-server".to_string(),
                "--stdio".to_string(),
            ];
            if let Ok(args_json) = serde_json::to_string(&args) {
                cmd.env("OORTY_AGENT_SERVER_ARGS_JSON", args_json);
            }
            println!("[Oorty Sidecar] Auto-wired Agent server: {:?} with args {:?}", node_bin, args);
        }

        #[cfg(unix)]
        {
            use std::os::unix::process::CommandExt;
            cmd.process_group(0);
        }

        let child = cmd
            .spawn()
            .map_err(|e| format!("Failed to spawn Node sidecar process: {}", e))?;

        let info = SidecarInfo {
            port,
            token: token.clone(),
            http_url: format!("http://127.0.0.1:{}", port),
            ws_url: format!("ws://127.0.0.1:{}/ws", port),
        };

        Ok((info, child))
    }

    pub fn new() -> Self {
        Self {
            info: Mutex::new(None),
            child: Arc::new(Mutex::new(None)),
            startup_lock: tokio::sync::Mutex::new(()),
        }
    }

    fn is_child_alive(&self) -> bool {
        let Ok(mut lock) = self.child.lock() else {
            return false;
        };
        matches!(lock.as_mut().map(|c| c.try_wait()), Some(Ok(None)))
    }

    pub fn ws_url_if_running(&self) -> Option<String> {
        if !self.is_child_alive() {
            return None;
        }
        self.info
            .lock()
            .ok()
            .and_then(|guard| guard.as_ref().map(|info| info.ws_url.clone()))
    }

    async fn wait_for_ready(
        http_client: &reqwest::Client,
        info: &SidecarInfo,
        child: &Arc<Mutex<Option<Child>>>,
    ) -> Result<(), String> {
        let deadline = tokio::time::Instant::now() + Duration::from_secs(20);
        let probe_url = format!("{}/api/server-info", info.http_url);

        loop {
            if let Ok(mut guard) = child.lock() {
                if let Some(proc_child) = guard.as_mut() {
                    if let Ok(Some(status)) = proc_child.try_wait() {
                        *guard = None;
                        return Err(format!(
                            "Oorty sidecar exited prematurely with status {}",
                            status
                        ));
                    }
                }
            }

            if let Ok(resp) = http_client
                .get(&probe_url)
                .bearer_auth(&info.token)
                .timeout(Duration::from_secs(2))
                .send()
                .await
            {
                if resp.status().is_success() {
                    return Ok(());
                }
            }

            if tokio::time::Instant::now() >= deadline {
                return Err(format!(
                    "Timeout waiting for Oorty sidecar on port {}",
                    info.port
                ));
            }
            tokio::time::sleep(Duration::from_millis(30)).await;
        }
    }

    async fn acquire_host_capability(
        http_client: &reqwest::Client,
        info: &SidecarInfo,
    ) -> Result<String, String> {
        let url = format!("{}/api/rpc-host-capability", info.http_url);
        let resp = http_client
            .post(&url)
            .bearer_auth(&info.token)
            .timeout(Duration::from_secs(5))
            .send()
            .await
            .map_err(|e| format!("Failed to acquire RPC host capability: {}", e))?;

        let status = resp.status();
        if !status.is_success() {
            let text = resp.text().await.unwrap_or_default();
            return Err(format!(
                "Failed to acquire RPC host capability: HTTP {} {}",
                status, text
            ));
        }

        let payload: serde_json::Value = resp
            .json()
            .await
            .map_err(|e| format!("Invalid /api/rpc-host-capability response: {}", e))?;
        let capability = payload
            .get("capability")
            .and_then(|v| v.as_str())
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .ok_or_else(|| {
                "Invalid response from /api/rpc-host-capability: missing capability ticket"
                    .to_string()
            })?;

        Ok(capability.to_string())
    }

    pub async fn ensure_started(&self, http_client: &reqwest::Client) -> Result<SidecarInfo, String> {
        let _guard = self.startup_lock.lock().await;

        if self.is_child_alive() {
            if let Ok(info_lock) = self.info.lock() {
                if let Some(ref info) = *info_lock {
                    return Ok(info.clone());
                }
            }
        }

        self.stop();
        let (new_info, new_child) = tokio::task::spawn_blocking(Self::spawn_process)
            .await
            .map_err(|e| format!("Sidecar spawn task panicked: {}", e))??;

        if let Ok(mut child_lock) = self.child.lock() {
            *child_lock = Some(new_child);
        }

        if let Err(err) = Self::wait_for_ready(http_client, &new_info, &self.child).await {
            self.stop();
            return Err(err);
        }

        if let Ok(mut info_lock) = self.info.lock() {
            *info_lock = Some(new_info.clone());
        }

        Ok(new_info)
    }

    pub async fn ensure_ready(
        &self,
        http_client: &reqwest::Client,
    ) -> Result<SidecarReadyInfo, String> {
        let info = self.ensure_started(http_client).await?;
        let capability = Self::acquire_host_capability(http_client, &info).await?;
        Ok(SidecarReadyInfo {
            port: info.port,
            token: info.token,
            http_url: info.http_url,
            ws_url: info.ws_url,
            capability,
        })
    }

    pub fn stop(&self) {
        if let Ok(mut info_lock) = self.info.lock() {
            *info_lock = None;
        }
        if let Ok(mut lock) = self.child.lock() {
            if let Some(mut child) = lock.take() {
                let pid = child.id();
                println!("[Oorty Sidecar] Terminating Node sidecar process group (pid: {})...", pid);
                #[cfg(unix)]
                unsafe {
                    libc::kill(-(pid as i32), libc::SIGTERM);
                }
                #[cfg(not(unix))]
                {
                    let _ = child.kill();
                }

                let timeout = std::time::Duration::from_millis(500);
                let start = std::time::Instant::now();
                let mut exited = false;
                while start.elapsed() < timeout {
                    match child.try_wait() {
                        Ok(Some(_)) => {
                            exited = true;
                            break;
                        }
                        Ok(None) => std::thread::sleep(std::time::Duration::from_millis(50)),
                        Err(_) => break,
                    }
                }
                if !exited {
                    #[cfg(unix)]
                    unsafe {
                        libc::kill(-(pid as i32), libc::SIGKILL);
                    }
                    #[cfg(not(unix))]
                    let _ = child.kill();
                }
                let _ = child.wait();
            }
        }
    }

    fn find_node_binary() -> Result<PathBuf, String> {
        if let Ok(bin) = std::env::var("OORTY_NODE_BINARY") {
            let p = PathBuf::from(bin);
            if p.exists() {
                return Ok(p);
            }
        }
        for candidate in ["/usr/bin/node", "/usr/local/bin/node"] {
            let p = PathBuf::from(candidate);
            if p.exists() {
                return Ok(p);
            }
        }
        // Fallback to literal "node" in PATH
        Ok(PathBuf::from("node"))
    }

    fn find_server_script() -> Result<PathBuf, String> {
        // Environment override
        if let Ok(env_path) = std::env::var("OORTY_SERVER_ENTRY") {
            let p = PathBuf::from(env_path);
            if p.exists() {
                return Ok(p);
            }
        }

        let mut candidates = Vec::new();

        // Monorepo known workspace root relative to compile-time manifest dir (preferred in local builds)
        let manifest_dir = PathBuf::from(env!("CARGO_MANIFEST_DIR"));
        candidates.push(manifest_dir.join("../../../packages/server/dist/entry-http.js"));
        candidates.push(manifest_dir.join("../../../pc/packages/server/dist/entry-http.js"));

        // Check relative to current exe (production / bundle installs)
        if let Ok(exe) = std::env::current_exe() {
            if let Some(parent) = exe.parent() {
                candidates.push(parent.join("resources").join("server").join("entry-http.js"));
                candidates.push(parent.join("server").join("entry-http.js"));
                candidates.push(parent.join("entry-http.js"));
                if let Some(grandparent) = parent.parent() {
                    candidates.push(grandparent.join("resources").join("server").join("entry-http.js"));
                    candidates.push(grandparent.join("share").join("oorty").join("server").join("entry-http.js"));
                }
            }
        }

        // Check relative to current working directory
        if let Ok(cwd) = std::env::current_dir() {
            candidates.push(cwd.join("pc").join("packages").join("server").join("dist").join("entry-http.js"));
            candidates.push(cwd.join("packages").join("server").join("dist").join("entry-http.js"));
            candidates.push(cwd.join("dist").join("entry-http.js"));
        }

        for c in candidates {
            if c.exists() {
                return Ok(c);
            }
        }

        Err("Could not find Oorty server script (entry-http.js). Set OORTY_SERVER_ENTRY to its location or install bundled resources.".to_string())
    }

    fn find_agent_script() -> Option<PathBuf> {
        if let Ok(env_path) = std::env::var("OORTY_AGENT_ENTRY") {
            let p = PathBuf::from(env_path);
            if p.exists() {
                return Some(p);
            }
        }

        let manifest_dir = PathBuf::from(env!("CARGO_MANIFEST_DIR"));
        let candidates = [
            manifest_dir.join("../../../pc/packages/desktop/bundled-agents/linux-x64/glm/oorty.cjs"),
            manifest_dir.join("../../../packages/desktop/bundled-agents/linux-x64/glm/oorty.cjs"),
            manifest_dir.join("../../../pc/apps/oorty-cli/packages/cli/dist/oorty.cjs"),
            manifest_dir.join("../../../apps/oorty-cli/packages/cli/dist/oorty.cjs"),
        ];

        for c in candidates {
            if c.exists() {
                return Some(c);
            }
        }

        if let Ok(exe) = std::env::current_exe() {
            if let Some(parent) = exe.parent() {
                for c in [
                    parent.join("resources").join("agent").join("oorty.cjs"),
                    parent.join("agent").join("oorty.cjs"),
                    parent.join("oorty.cjs"),
                ] {
                    if c.exists() {
                        return Some(c);
                    }
                }
                if let Some(grandparent) = parent.parent() {
                    let gp = grandparent.join("share").join("oorty").join("agent").join("oorty.cjs");
                    if gp.exists() {
                        return Some(gp);
                    }
                }
            }
        }

        None
    }
}

impl Drop for SidecarManager {
    fn drop(&mut self) {
        self.stop();
    }
}
