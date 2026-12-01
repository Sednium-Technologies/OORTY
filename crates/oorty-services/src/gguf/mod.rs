use crate::runtime::{RuntimeEngineKind, RuntimeManager};
use oorty_core::error::{OortyError, Result};
use serde::{Deserialize, Serialize};
use std::path::PathBuf;
use std::process::{Child, Command, Stdio};
use std::sync::{Arc, Mutex, OnceLock};
use sysinfo::{MemoryRefreshKind, RefreshKind, System};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct OortyGGUFStatus {
    pub running: bool,
    pub port: Option<u16>,
    pub endpoint: Option<String>,
    pub model_path: Option<String>,
    pub model_name: Option<String>,
    pub gpu_layers: u32,
    pub context_size: u32,
    pub error: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct OortyGGUFLaunchOptions {
    pub model_path: String,
    pub mmproj_path: Option<String>,
    pub port: Option<u16>,
    pub context_size: Option<u32>,
    pub gpu_layers: Option<u32>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct OortyHardwareProfile {
    pub cpu_cores: usize,
    pub total_ram_gb: f64,
    pub gpu_vendor: String,
    pub recommended_gpu_layers: u32,
    pub recommended_threads: usize,
}

static HARDWARE_PROFILE: OnceLock<OortyHardwareProfile> = OnceLock::new();

fn cached_hardware_profile() -> &'static OortyHardwareProfile {
    HARDWARE_PROFILE.get_or_init(|| {
        let sys = System::new_with_specifics(
            RefreshKind::nothing().with_memory(MemoryRefreshKind::everything()),
        );

        let cpu_cores = std::thread::available_parallelism()
            .map(|n| n.get())
            .unwrap_or(1);
        let total_ram_gb = sys.total_memory() as f64 / (1024.0 * 1024.0 * 1024.0);

        let gpu_vendor = if cfg!(target_os = "macos") {
            "apple".to_string()
        } else if std::path::Path::new("/dev/nvidia0").exists()
            || std::path::Path::new("/proc/driver/nvidia").exists()
        {
            "nvidia".to_string()
        } else if std::path::Path::new("/dev/kfd").exists() {
            "amd".to_string()
        } else {
            let mut detected = "cpu".to_string();
            if let Ok(entries) = std::fs::read_dir("/sys/class/drm") {
                for entry in entries.flatten() {
                    let name = entry.file_name().to_string_lossy().to_string();
                    if name.starts_with("renderD") {
                        let vendor_path = entry.path().join("device/vendor");
                        if let Ok(vendor_str) = std::fs::read_to_string(vendor_path) {
                            match vendor_str.trim().to_lowercase().as_str() {
                                "0x10de" => {
                                    detected = "nvidia".to_string();
                                    break;
                                }
                                "0x1002" => {
                                    detected = "amd".to_string();
                                    break;
                                }
                                "0x8086" => {
                                    detected = "intel".to_string();
                                    break;
                                }
                                _ => {}
                            }
                        }
                    }
                }
            }
            detected
        };

        let recommended_gpu_layers = match gpu_vendor.as_str() {
            "apple" => 33,
            "nvidia" => 33,
            "amd" => 33,
            _ => 0,
        };
        let recommended_threads = (cpu_cores.saturating_sub(1)).max(1);

        OortyHardwareProfile {
            cpu_cores,
            total_ram_gb,
            gpu_vendor,
            recommended_gpu_layers,
            recommended_threads,
        }
    })
}

pub struct GgufSupervisor {
    child: Arc<Mutex<Option<Child>>>,
    status: Arc<Mutex<OortyGGUFStatus>>,
    runtime_manager: Arc<RuntimeManager>,
}

impl Default for GgufSupervisor {
    fn default() -> Self {
        Self::new()
    }
}

impl GgufSupervisor {
    pub fn new() -> Self {
        Self::with_runtime_manager(Arc::new(RuntimeManager::new()))
    }

    pub fn with_runtime_manager(runtime_manager: Arc<RuntimeManager>) -> Self {
        Self {
            child: Arc::new(Mutex::new(None)),
            status: Arc::new(Mutex::new(OortyGGUFStatus {
                running: false,
                port: None,
                endpoint: None,
                model_path: None,
                model_name: None,
                gpu_layers: 0,
                context_size: 2048,
                error: None,
            })),
            runtime_manager,
        }
    }

    pub fn resolve_llama_binary(&self) -> PathBuf {
        if let Some(managed) = self
            .runtime_manager
            .resolve_active_binary(RuntimeEngineKind::LlamaCpp)
        {
            return managed;
        }
        PathBuf::from(if cfg!(windows) {
            "llama-server.exe"
        } else {
            "llama-server"
        })
    }

    pub fn get_hardware_profile(&self) -> OortyHardwareProfile {
        cached_hardware_profile().clone()
    }

    pub fn get_status(&self) -> OortyGGUFStatus {
        self.status.lock().unwrap().clone()
    }

    pub fn start(&self, options: OortyGGUFLaunchOptions) -> Result<OortyGGUFStatus> {
        let mut child_guard = self.child.lock().unwrap();
        if child_guard.is_some() {
            return Ok(self.get_status());
        }

        let port = options.port.unwrap_or(8080);
        let ctx = options.context_size.unwrap_or(4096);
        let ngl = options.gpu_layers.unwrap_or(0);

        let model_name = std::path::Path::new(&options.model_path)
            .file_name()
            .map(|n| n.to_string_lossy().to_string())
            .unwrap_or_else(|| "model.gguf".to_string());

        let llama_bin = self.resolve_llama_binary();
        let mut cmd = Command::new(&llama_bin);
        cmd.arg("-m")
            .arg(&options.model_path)
            .arg("--port")
            .arg(port.to_string())
            .arg("-c")
            .arg(ctx.to_string())
            .arg("-ngl")
            .arg(ngl.to_string());

        if let Some(ref mmproj) = options.mmproj_path {
            cmd.arg("--mmproj").arg(mmproj);
        }

        let child = cmd
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .spawn()
            .map_err(|e| OortyError::Gguf(format!("Failed to spawn llama-server: {}", e)))?;

        *child_guard = Some(child);

        let endpoint = format!("http://127.0.0.1:{}", port);
        let new_status = OortyGGUFStatus {
            running: true,
            port: Some(port),
            endpoint: Some(endpoint),
            model_path: Some(options.model_path),
            model_name: Some(model_name),
            gpu_layers: ngl,
            context_size: ctx,
            error: None,
        };

        *self.status.lock().unwrap() = new_status.clone();
        Ok(new_status)
    }

    pub fn stop(&self) -> Result<OortyGGUFStatus> {
        let mut child_guard = self.child.lock().unwrap();
        if let Some(mut child) = child_guard.take() {
            let _ = child.kill();
        }

        let new_status = OortyGGUFStatus {
            running: false,
            port: None,
            endpoint: None,
            model_path: None,
            model_name: None,
            gpu_layers: 0,
            context_size: 2048,
            error: None,
        };

        *self.status.lock().unwrap() = new_status.clone();
        Ok(new_status)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn hardware_profile_has_non_zero_cores_and_is_cached() {
        let supervisor = GgufSupervisor::new();
        let first = supervisor.get_hardware_profile();
        let second = supervisor.get_hardware_profile();

        assert!(first.cpu_cores > 0);
        assert!(first.recommended_threads >= 1);
        assert_eq!(first, second);
        assert!(std::ptr::eq(cached_hardware_profile(), cached_hardware_profile()));
    }

    #[test]
    fn resolves_managed_llama_cpp_binary_before_path_fallback() {
        let root = std::env::temp_dir().join(format!("oorty-gguf-rt-{}", uuid::Uuid::new_v4()));
        let version_dir = root.join("llama_cpp").join("b5000");
        std::fs::create_dir_all(&version_dir).unwrap();
        let bin_name = if cfg!(windows) {
            "llama-server.exe"
        } else {
            "llama-server"
        };
        let bin_path = version_dir.join(bin_name);
        std::fs::write(&bin_path, b"fake-llama-server").unwrap();
        std::fs::write(
            root.join("llama_cpp").join("active.json"),
            format!(
                "{{\"activeVersion\":\"b5000\",\"binaryRelativePath\":\"{}\"}}",
                bin_name
            ),
        )
        .unwrap();

        let supervisor = GgufSupervisor::with_runtime_manager(Arc::new(RuntimeManager::with_root(&root)));
        assert_eq!(supervisor.resolve_llama_binary(), bin_path);

        let fallback_supervisor = GgufSupervisor::with_runtime_manager(Arc::new(
            RuntimeManager::with_root(root.join("empty")),
        ));
        assert_eq!(fallback_supervisor.resolve_llama_binary(), PathBuf::from(bin_name));

        let _ = std::fs::remove_dir_all(&root);
    }
}
