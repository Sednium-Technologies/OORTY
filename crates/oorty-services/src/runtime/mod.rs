use flate2::read::GzDecoder;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::fs::{self, File};
use std::io::{self, Read, Write};
use std::path::{Component, Path, PathBuf};
use std::process::Command;
use thiserror::Error;

const DEFAULT_GITHUB_API_BASE: &str = "https://api.github.com";

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum RuntimeEngineKind {
    LlamaCpp,
    Onnxruntime,
    Litert,
    Mnn,
    Executorch,
    Cloudflared,
    Bore,
}

impl RuntimeEngineKind {
    pub const ALL: [Self; 7] = [
        Self::LlamaCpp,
        Self::Onnxruntime,
        Self::Litert,
        Self::Mnn,
        Self::Executorch,
        Self::Cloudflared,
        Self::Bore,
    ];

    pub const fn as_str(self) -> &'static str {
        match self {
            Self::LlamaCpp => "llama_cpp",
            Self::Onnxruntime => "onnxruntime",
            Self::Litert => "litert",
            Self::Mnn => "mnn",
            Self::Executorch => "executorch",
            Self::Cloudflared => "cloudflared",
            Self::Bore => "bore",
        }
    }

    pub const fn is_shared_library(self) -> bool {
        matches!(
            self,
            Self::Onnxruntime | Self::Litert | Self::Mnn | Self::Executorch
        )
    }

    pub fn primary_filenames(self, target_os: &str) -> &'static [&'static str] {
        match (self, target_os) {
            (Self::LlamaCpp, "windows") => &["llama-server.exe"],
            (Self::LlamaCpp, _) => &["llama-server"],
            (Self::Onnxruntime, "windows") => &["onnxruntime.dll"],
            (Self::Onnxruntime, "macos") => &["libonnxruntime.dylib"],
            (Self::Onnxruntime, _) => &["libonnxruntime.so", "libonnxruntime.so.1"],
            (Self::Litert, "windows") => &["litert.dll", "tensorflowlite_c.dll"],
            (Self::Litert, "macos") => &["liblitert.dylib", "libtensorflowlite_c.dylib"],
            (Self::Litert, _) => &["liblitert.so", "libtensorflowlite_c.so"],
            (Self::Mnn, "windows") => &["MNN.dll", "mnn.dll"],
            (Self::Mnn, "macos") => &["libMNN.dylib", "libmnn.dylib"],
            (Self::Mnn, _) => &["libMNN.so", "libmnn.so"],
            (Self::Executorch, "windows") => &["executorch.dll"],
            (Self::Executorch, "macos") => &["libexecutorch.dylib"],
            (Self::Executorch, _) => &["libexecutorch.so"],
            (Self::Cloudflared, "windows") => &["cloudflared.exe"],
            (Self::Cloudflared, _) => &["cloudflared"],
            (Self::Bore, "windows") => &["bore.exe"],
            (Self::Bore, _) => &["bore"],
        }
    }

    fn asset_aliases(self) -> &'static [&'static str] {
        match self {
            Self::LlamaCpp => &["llama_cpp", "llama-cpp", "llama.cpp", "llama-server"],
            Self::Onnxruntime => &["onnxruntime", "onnx-runtime"],
            Self::Litert => &["litert", "lite-rt"],
            Self::Mnn => &["mnn"],
            Self::Executorch => &["executorch"],
            Self::Cloudflared => &["cloudflared"],
            Self::Bore => &["bore"],
        }
    }
}

impl std::fmt::Display for RuntimeEngineKind {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(self.as_str())
    }
}

impl std::str::FromStr for RuntimeEngineKind {
    type Err = RuntimeError;

    fn from_str(s: &str) -> Result<Self, Self::Err> {
        match s.trim() {
            "llama_cpp" => Ok(Self::LlamaCpp),
            "onnxruntime" => Ok(Self::Onnxruntime),
            "litert" => Ok(Self::Litert),
            "mnn" => Ok(Self::Mnn),
            "executorch" => Ok(Self::Executorch),
            "cloudflared" => Ok(Self::Cloudflared),
            "bore" => Ok(Self::Bore),
            other => Err(RuntimeError::UnknownEngine(other.to_string())),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RuntimeBinaryStatus {
    pub engine: RuntimeEngineKind,
    pub installed: bool,
    pub active_version: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub previous_version: Option<String>,
    pub binary_path: Option<String>,
    pub healthy: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub last_error: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RuntimeInstallReceipt {
    pub engine: RuntimeEngineKind,
    pub version: String,
    pub binary_path: String,
    pub sha256: String,
    pub installed_at: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub rolled_back_from: Option<String>,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ActiveRuntimeMetadata {
    pub active_version: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub previous_version: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub binary_relative_path: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub sha256: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub installed_at: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub last_error: Option<String>,
}

#[derive(Debug, Error)]
pub enum RuntimeError {
    #[error("Unknown runtime engine '{0}'")]
    UnknownEngine(String),

    #[error("Invalid runtime version '{0}'")]
    InvalidVersion(String),

    #[error("No compatible release asset found for {engine} ({os}/{arch})")]
    AssetNotFound {
        engine: RuntimeEngineKind,
        os: String,
        arch: String,
    },

    #[error("Missing SHA-256 digest for {engine} {version}")]
    MissingChecksum {
        engine: RuntimeEngineKind,
        version: String,
    },

    #[error("SHA-256 checksum mismatch for {engine} {version}: expected {expected}, got {actual}")]
    ChecksumMismatch {
        engine: RuntimeEngineKind,
        version: String,
        expected: String,
        actual: String,
    },

    #[error("Healthcheck failed for {engine} {version}: {reason}")]
    HealthCheckFailed {
        engine: RuntimeEngineKind,
        version: String,
        rolled_back_to: Option<String>,
        reason: String,
    },

    #[error("No previous version available to roll back {0}")]
    NoPreviousVersion(RuntimeEngineKind),

    #[error("Extracted artifact for {engine} {version} did not contain expected binary")]
    BinaryNotFound {
        engine: RuntimeEngineKind,
        version: String,
    },

    #[error("HTTP error: {0}")]
    Http(String),

    #[error("I/O error: {0}")]
    Io(#[from] io::Error),

    #[error("JSON error: {0}")]
    Json(#[from] serde_json::Error),
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct GitHubReleaseAsset {
    pub name: String,
    pub browser_download_url: String,
    #[serde(default)]
    pub size: u64,
    #[serde(default)]
    pub digest: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct GitHubRelease {
    pub tag_name: String,
    #[serde(default)]
    pub name: Option<String>,
    #[serde(default)]
    pub prerelease: bool,
    #[serde(default)]
    pub draft: bool,
    #[serde(default)]
    pub body: Option<String>,
    #[serde(default)]
    pub published_at: Option<String>,
    #[serde(default)]
    pub assets: Vec<GitHubReleaseAsset>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ResolvedRuntimeAsset {
    pub engine: RuntimeEngineKind,
    pub version: String,
    pub asset_name: String,
    pub download_url: String,
    pub sha256: Option<String>,
    pub sha256_url: Option<String>,
}

#[derive(Debug, Clone)]
pub struct RuntimeInstallSpec {
    pub engine: RuntimeEngineKind,
    pub version: String,
    pub asset_name: String,
    pub download_url: String,
    pub expected_sha256: String,
}

pub trait RuntimeHealthProbe: Send + Sync {
    fn check(&self, engine: RuntimeEngineKind, binary_path: &Path) -> Result<(), String>;
}

#[derive(Debug, Default, Clone, Copy)]
pub struct DefaultHealthProbe;

impl RuntimeHealthProbe for DefaultHealthProbe {
    fn check(&self, engine: RuntimeEngineKind, binary_path: &Path) -> Result<(), String> {
        let meta = fs::metadata(binary_path).map_err(|e| {
            format!(
                "Runtime binary missing at {}: {}",
                binary_path.display(),
                e
            )
        })?;
        if !meta.is_file() || meta.len() == 0 {
            return Err(format!(
                "Runtime binary at {} is empty or not a regular file",
                binary_path.display()
            ));
        }

        if engine.is_shared_library() {
            let mut file = File::open(binary_path)
                .map_err(|e| format!("Failed to open shared library: {}", e))?;
            let mut header = [0u8; 4];
            let read_len = file
                .read(&mut header)
                .map_err(|e| format!("Failed to read shared library header: {}", e))?;
            if read_len == 0 {
                return Err("Shared library is empty".to_string());
            }
            return Ok(());
        }

        let output = Command::new(binary_path)
            .arg("--version")
            .output()
            .map_err(|e| format!("Failed to execute {}: {}", binary_path.display(), e))?;
        if output.status.success() {
            return Ok(());
        }

        let help_output = Command::new(binary_path)
            .arg("--help")
            .output()
            .map_err(|e| format!("Failed to execute {}: {}", binary_path.display(), e))?;
        if help_output.status.success() {
            return Ok(());
        }

        let stderr = String::from_utf8_lossy(&output.stderr);
        Err(format!(
            "Binary exited with status {}: {}",
            output
                .status
                .code()
                .map(|c| c.to_string())
                .unwrap_or_else(|| "signal".to_string()),
            stderr.trim()
        ))
    }
}

pub struct FnHealthProbe<F>(pub F);

impl<F> FnHealthProbe<F>
where
    F: Fn(RuntimeEngineKind, &Path) -> Result<(), String> + Send + Sync,
{
    pub fn new(f: F) -> Self {
        Self(f)
    }
}

impl<F> RuntimeHealthProbe for FnHealthProbe<F>
where
    F: Fn(RuntimeEngineKind, &Path) -> Result<(), String> + Send + Sync,
{
    fn check(&self, engine: RuntimeEngineKind, binary_path: &Path) -> Result<(), String> {
        (self.0)(engine, binary_path)
    }
}

#[derive(Clone)]
pub struct RuntimeManager {
    root: PathBuf,
    http_client: reqwest::Client,
}

impl Default for RuntimeManager {
    fn default() -> Self {
        Self::new()
    }
}

impl RuntimeManager {
    pub fn new() -> Self {
        let root = default_runtimes_root();
        Self::with_root(root)
    }

    pub fn with_root(root: impl Into<PathBuf>) -> Self {
        let http_client = reqwest::Client::builder()
            .user_agent("oorty-runtime-manager/3.5")
            .build()
            .unwrap_or_else(|_| reqwest::Client::new());
        Self {
            root: root.into(),
            http_client,
        }
    }

    pub fn with_client_and_root(http_client: reqwest::Client, root: impl Into<PathBuf>) -> Self {
        Self {
            root: root.into(),
            http_client,
        }
    }

    pub fn root(&self) -> &Path {
        &self.root
    }

    pub fn engine_dir(&self, engine: RuntimeEngineKind) -> PathBuf {
        self.root.join(engine.as_str())
    }

    pub fn active_file_path(&self, engine: RuntimeEngineKind) -> PathBuf {
        self.engine_dir(engine).join("active.json")
    }

    pub fn version_dir(
        &self,
        engine: RuntimeEngineKind,
        version: &str,
    ) -> Result<PathBuf, RuntimeError> {
        let normalized = validate_version(version)?;
        Ok(self.engine_dir(engine).join(normalized))
    }

    pub fn resolve_active_binary(&self, engine: RuntimeEngineKind) -> Option<PathBuf> {
        let meta = self.read_active_metadata(engine).ok()??;
        let active_version = meta.active_version.as_deref()?;
        let version_dir = self.version_dir(engine, active_version).ok()?;

        if let Some(rel) = meta.binary_relative_path.as_deref() {
            let candidate = version_dir.join(rel);
            if candidate.is_file() {
                return Some(candidate);
            }
        }

        find_primary_binary_in_dir(&version_dir, engine, current_os())
    }

    pub fn status(&self, engine: RuntimeEngineKind) -> RuntimeBinaryStatus {
        let meta = match self.read_active_metadata(engine) {
            Ok(m) => m,
            Err(err) => {
                return RuntimeBinaryStatus {
                    engine,
                    installed: false,
                    active_version: None,
                    previous_version: None,
                    binary_path: None,
                    healthy: false,
                    last_error: Some(err.to_string()),
                };
            }
        };

        let Some(meta) = meta else {
            return RuntimeBinaryStatus {
                engine,
                installed: false,
                active_version: None,
                previous_version: None,
                binary_path: None,
                healthy: false,
                last_error: None,
            };
        };

        let binary_path = self.resolve_active_binary(engine);
        let installed = meta.active_version.is_some() && binary_path.is_some();
        let healthy = installed && meta.last_error.is_none();

        RuntimeBinaryStatus {
            engine,
            installed,
            active_version: meta.active_version,
            previous_version: meta.previous_version,
            binary_path: binary_path.map(|p| p.to_string_lossy().into_owned()),
            healthy,
            last_error: meta.last_error,
        }
    }

    pub fn list_statuses(&self) -> Vec<RuntimeBinaryStatus> {
        RuntimeEngineKind::ALL
            .iter()
            .map(|&engine| self.status(engine))
            .collect()
    }

    pub async fn fetch_github_releases(
        &self,
        api_base: &str,
        repo_slug: &str,
    ) -> Result<Vec<GitHubRelease>, RuntimeError> {
        let base = api_base.trim_end_matches('/');
        let slug = repo_slug.trim().trim_matches('/');
        let url = format!("{base}/repos/{slug}/releases");

        let response = self
            .http_client
            .get(&url)
            .header("Accept", "application/vnd.github+json")
            .send()
            .await
            .map_err(|e| RuntimeError::Http(e.to_string()))?;

        if !response.status().is_success() {
            return Err(RuntimeError::Http(format!(
                "GitHub releases request to {} returned HTTP {}",
                url,
                response.status()
            )));
        }

        response
            .json::<Vec<GitHubRelease>>()
            .await
            .map_err(|e| RuntimeError::Http(format!("Invalid GitHub releases JSON: {e}")))
    }

    pub async fn install(
        &self,
        engine: RuntimeEngineKind,
        version: Option<&str>,
    ) -> Result<RuntimeInstallReceipt, RuntimeError> {
        self.install_from_github(
            DEFAULT_GITHUB_API_BASE,
            oorty_core::DEFAULT_GITHUB_REPO,
            engine,
            version,
        )
        .await
    }

    pub async fn install_from_github(
        &self,
        api_base: &str,
        repo_slug: &str,
        engine: RuntimeEngineKind,
        version: Option<&str>,
    ) -> Result<RuntimeInstallReceipt, RuntimeError> {
        self.install_from_github_with_probe(
            api_base,
            repo_slug,
            engine,
            version,
            &DefaultHealthProbe,
        )
        .await
    }

    pub async fn install_from_github_with_probe(
        &self,
        api_base: &str,
        repo_slug: &str,
        engine: RuntimeEngineKind,
        version: Option<&str>,
        probe: &dyn RuntimeHealthProbe,
    ) -> Result<RuntimeInstallReceipt, RuntimeError> {
        let releases = self.fetch_github_releases(api_base, repo_slug).await?;
        let asset = select_runtime_release_asset(
            &releases,
            engine,
            version,
            current_os(),
            current_arch(),
        )?;
        let expected_sha256 = self.resolve_sha256_for_asset(&asset).await?;
        let spec = RuntimeInstallSpec {
            engine: asset.engine,
            version: asset.version,
            asset_name: asset.asset_name,
            download_url: asset.download_url,
            expected_sha256,
        };
        self.install_spec_with_probe(&spec, probe).await
    }

    pub async fn resolve_sha256_for_asset(
        &self,
        asset: &ResolvedRuntimeAsset,
    ) -> Result<String, RuntimeError> {
        if let Some(digest) = asset.sha256.as_deref() {
            if let Some(parsed) = normalize_sha256_hex(digest) {
                return Ok(parsed);
            }
        }

        if let Some(sha_url) = asset.sha256_url.as_deref() {
            let response = self
                .http_client
                .get(sha_url)
                .send()
                .await
                .map_err(|e| RuntimeError::Http(e.to_string()))?;
            if !response.status().is_success() {
                return Err(RuntimeError::Http(format!(
                    "Checksum request to {} returned HTTP {}",
                    sha_url,
                    response.status()
                )));
            }
            let text = response
                .text()
                .await
                .map_err(|e| RuntimeError::Http(e.to_string()))?;
            if let Some(parsed) = parse_sha256_text(&text, &asset.asset_name) {
                return Ok(parsed);
            }
        }

        Err(RuntimeError::MissingChecksum {
            engine: asset.engine,
            version: asset.version.clone(),
        })
    }

    pub async fn install_spec_with_probe(
        &self,
        spec: &RuntimeInstallSpec,
        probe: &dyn RuntimeHealthProbe,
    ) -> Result<RuntimeInstallReceipt, RuntimeError> {
        let version = validate_version(&spec.version)?;
        let expected_sha256 = normalize_sha256_hex(&spec.expected_sha256).ok_or_else(|| {
            RuntimeError::MissingChecksum {
                engine: spec.engine,
                version: version.clone(),
            }
        })?;

        let engine_dir = self.engine_dir(spec.engine);
        let tmp_dir = engine_dir.join(".tmp");
        fs::create_dir_all(&tmp_dir)?;

        let tmp_file_path = tmp_dir.join(format!("{}-{}.tmp", version, uuid::Uuid::new_v4()));

        let download_result = self
            .download_and_verify_to_tmp(&spec.download_url, &tmp_file_path, &expected_sha256)
            .await;

        let actual_sha256 = match download_result {
            Ok(actual) => actual,
            Err(DownloadVerifyError::Mismatch { actual }) => {
                let _ = fs::remove_file(&tmp_file_path);
                return Err(RuntimeError::ChecksumMismatch {
                    engine: spec.engine,
                    version,
                    expected: expected_sha256,
                    actual,
                });
            }
            Err(DownloadVerifyError::Other(err)) => {
                let _ = fs::remove_file(&tmp_file_path);
                return Err(err);
            }
        };

        let staging_dir = engine_dir.join(format!(".staging-{}-{}", version, uuid::Uuid::new_v4()));
        fs::create_dir_all(&staging_dir)?;

        let stage_res = stage_downloaded_artifact(
            &tmp_file_path,
            &staging_dir,
            spec.engine,
            &spec.asset_name,
            current_os(),
        );
        let _ = fs::remove_file(&tmp_file_path);

        if let Err(err) = stage_res {
            let _ = fs::remove_dir_all(&staging_dir);
            return Err(err);
        }

        let Some(staged_binary) =
            find_primary_binary_in_dir(&staging_dir, spec.engine, current_os())
        else {
            let _ = fs::remove_dir_all(&staging_dir);
            return Err(RuntimeError::BinaryNotFound {
                engine: spec.engine,
                version,
            });
        };

        let binary_rel_path = staged_binary
            .strip_prefix(&staging_dir)
            .unwrap_or(&staged_binary)
            .to_string_lossy()
            .into_owned();

        let target_version_dir = engine_dir.join(&version);
        let prev_meta = self.read_active_metadata(spec.engine)?.unwrap_or_default();
        let prev_active_version = prev_meta.active_version.clone();

        let backup_existing_dir = if target_version_dir.exists() {
            let backup = engine_dir.join(format!(".backup-{}-{}", version, uuid::Uuid::new_v4()));
            fs::rename(&target_version_dir, &backup)?;
            Some(backup)
        } else {
            None
        };

        if let Err(err) = fs::rename(&staging_dir, &target_version_dir) {
            if let Some(backup) = backup_existing_dir {
                let _ = fs::rename(&backup, &target_version_dir);
            }
            let _ = fs::remove_dir_all(&staging_dir);
            return Err(err.into());
        }

        let installed_binary_path = target_version_dir.join(&binary_rel_path);
        let installed_at = chrono::Utc::now().to_rfc3339();

        let next_previous_version = match prev_active_version.as_deref() {
            Some(prev) if prev != version => Some(prev.to_string()),
            _ => prev_meta.previous_version.clone(),
        };

        let new_meta = ActiveRuntimeMetadata {
            active_version: Some(version.clone()),
            previous_version: next_previous_version,
            binary_relative_path: Some(binary_rel_path),
            sha256: Some(actual_sha256.clone()),
            installed_at: Some(installed_at.clone()),
            last_error: None,
        };
        self.write_active_metadata(spec.engine, &new_meta)?;

        if let Err(reason) = probe.check(spec.engine, &installed_binary_path) {
            // Auto-rollback to previous_version on healthcheck failure.
            let rollback_err_msg = match prev_active_version.as_deref() {
                Some(prev) => format!(
                    "Healthcheck failed for {} {}: {}; auto-rolled back to {}",
                    spec.engine, version, reason, prev
                ),
                None => format!(
                    "Healthcheck failed for {} {}: {}; no previous version to roll back to",
                    spec.engine, version, reason
                ),
            };

            let mut restored_meta = prev_meta.clone();
            restored_meta.last_error = Some(rollback_err_msg);
            self.write_active_metadata(spec.engine, &restored_meta)?;

            let _ = fs::remove_dir_all(&target_version_dir);
            if let Some(backup) = backup_existing_dir {
                if prev_active_version.as_deref() == Some(version.as_str()) {
                    let _ = fs::rename(&backup, &target_version_dir);
                } else {
                    let _ = fs::remove_dir_all(&backup);
                }
            }

            return Err(RuntimeError::HealthCheckFailed {
                engine: spec.engine,
                version,
                rolled_back_to: prev_active_version,
                reason,
            });
        }

        if let Some(backup) = backup_existing_dir {
            let _ = fs::remove_dir_all(&backup);
        }

        Ok(RuntimeInstallReceipt {
            engine: spec.engine,
            version,
            binary_path: installed_binary_path.to_string_lossy().into_owned(),
            sha256: actual_sha256,
            installed_at,
            rolled_back_from: None,
        })
    }

    pub fn rollback(&self, engine: RuntimeEngineKind) -> Result<RuntimeBinaryStatus, RuntimeError> {
        let mut meta = self
            .read_active_metadata(engine)?
            .ok_or(RuntimeError::NoPreviousVersion(engine))?;
        let previous = meta
            .previous_version
            .clone()
            .ok_or(RuntimeError::NoPreviousVersion(engine))?;
        let prev_dir = self.version_dir(engine, &previous)?;
        let prev_bin = find_primary_binary_in_dir(&prev_dir, engine, current_os()).ok_or_else(
            || RuntimeError::BinaryNotFound {
                engine,
                version: previous.clone(),
            },
        )?;
        let rel = prev_bin
            .strip_prefix(&prev_dir)
            .unwrap_or(&prev_bin)
            .to_string_lossy()
            .into_owned();

        let current = meta.active_version.take();
        meta.active_version = Some(previous);
        meta.previous_version = current;
        meta.binary_relative_path = Some(rel);
        meta.last_error = None;
        self.write_active_metadata(engine, &meta)?;

        Ok(self.status(engine))
    }

    async fn download_and_verify_to_tmp(
        &self,
        url: &str,
        tmp_path: &Path,
        expected_sha256: &str,
    ) -> Result<String, DownloadVerifyError> {
        let response = self
            .http_client
            .get(url)
            .send()
            .await
            .map_err(|e| DownloadVerifyError::Other(RuntimeError::Http(e.to_string())))?;

        if !response.status().is_success() {
            return Err(DownloadVerifyError::Other(RuntimeError::Http(format!(
                "Download from {} returned HTTP {}",
                url,
                response.status()
            ))));
        }

        let bytes = response
            .bytes()
            .await
            .map_err(|e| DownloadVerifyError::Other(RuntimeError::Http(e.to_string())))?;

        let mut hasher = Sha256::new();
        hasher.update(&bytes);
        let actual = hex::encode(hasher.finalize());

        let mut file = File::create(tmp_path)
            .map_err(|e| DownloadVerifyError::Other(RuntimeError::Io(e)))?;
        file.write_all(&bytes)
            .map_err(|e| DownloadVerifyError::Other(RuntimeError::Io(e)))?;
        file.flush()
            .map_err(|e| DownloadVerifyError::Other(RuntimeError::Io(e)))?;

        if actual != expected_sha256 {
            return Err(DownloadVerifyError::Mismatch { actual });
        }

        Ok(actual)
    }

    fn read_active_metadata(
        &self,
        engine: RuntimeEngineKind,
    ) -> Result<Option<ActiveRuntimeMetadata>, RuntimeError> {
        let path = self.active_file_path(engine);
        if !path.is_file() {
            return Ok(None);
        }
        let raw = fs::read_to_string(&path)?;
        let parsed: ActiveRuntimeMetadata = serde_json::from_str(&raw)?;
        Ok(Some(parsed))
    }

    fn write_active_metadata(
        &self,
        engine: RuntimeEngineKind,
        meta: &ActiveRuntimeMetadata,
    ) -> Result<(), RuntimeError> {
        let engine_dir = self.engine_dir(engine);
        fs::create_dir_all(&engine_dir)?;
        let active_path = self.active_file_path(engine);
        let tmp_path = engine_dir.join(format!("active.json.tmp.{}", uuid::Uuid::new_v4()));
        let json = serde_json::to_string_pretty(meta)?;
        fs::write(&tmp_path, json)?;
        fs::rename(&tmp_path, &active_path)?;
        Ok(())
    }
}

enum DownloadVerifyError {
    Mismatch { actual: String },
    Other(RuntimeError),
}

pub fn default_runtimes_root() -> PathBuf {
    oorty_core::get_home_dir()
        .unwrap_or_else(|| PathBuf::from("."))
        .join(".oorty")
        .join("runtimes")
}

pub fn current_os() -> &'static str {
    if cfg!(target_os = "windows") {
        "windows"
    } else if cfg!(target_os = "macos") {
        "macos"
    } else {
        "linux"
    }
}

pub fn current_arch() -> &'static str {
    if cfg!(target_arch = "aarch64") {
        "aarch64"
    } else if cfg!(target_arch = "x86_64") {
        "x86_64"
    } else {
        std::env::consts::ARCH
    }
}

fn validate_version(version: &str) -> Result<String, RuntimeError> {
    let trimmed = version.trim().trim_start_matches('v');
    if trimmed.is_empty() || trimmed.contains('/') || trimmed.contains('\\') || trimmed.contains("..")
    {
        return Err(RuntimeError::InvalidVersion(version.to_string()));
    }
    Ok(trimmed.to_string())
}

fn normalize_sha256_hex(input: &str) -> Option<String> {
    let trimmed = input.trim();
    let hex_part = trimmed
        .strip_prefix("sha256:")
        .or_else(|| trimmed.strip_prefix("SHA256:"))
        .unwrap_or(trimmed)
        .trim();
    if hex_part.len() == 64 && hex_part.bytes().all(|b| b.is_ascii_hexdigit()) {
        Some(hex_part.to_ascii_lowercase())
    } else {
        None
    }
}

pub fn parse_sha256_text(text: &str, target_asset_name: &str) -> Option<String> {
    let mut fallback_single: Option<String> = None;
    for line in text.lines() {
        let trimmed = line.trim();
        if trimmed.is_empty() {
            continue;
        }
        // BSD format: SHA256 (filename) = <hex>
        if let Some(rest) = trimmed.strip_prefix("SHA256 (") {
            if let Some((fname, digest)) = rest.split_once(") = ") {
                if fname == target_asset_name {
                    if let Some(hex) = normalize_sha256_hex(digest) {
                        return Some(hex);
                    }
                }
            }
        }
        let mut parts = trimmed.split_whitespace();
        if let Some(first) = parts.next() {
            if let Some(hex) = normalize_sha256_hex(first) {
                match parts.next() {
                    Some(fname) => {
                        let clean_fname = fname.trim_start_matches('*');
                        if clean_fname == target_asset_name
                            || Path::new(clean_fname).file_name().and_then(|s| s.to_str())
                                == Some(target_asset_name)
                        {
                            return Some(hex);
                        }
                    }
                    None => {
                        fallback_single = Some(hex);
                    }
                }
            }
        }
    }
    fallback_single
}

fn os_tokens(os: &str) -> &'static [&'static str] {
    match os {
        "windows" => &["windows", "win64", "win32", "win"],
        "macos" => &["macos", "darwin", "osx", "apple"],
        _ => &["linux"],
    }
}

fn arch_tokens(arch: &str) -> &'static [&'static str] {
    match arch {
        "aarch64" | "arm64" => &["aarch64", "arm64"],
        _ => &["x86_64", "amd64", "x64"],
    }
}

fn is_sidecar_asset(name_lower: &str) -> bool {
    name_lower.ends_with(".sha256")
        || name_lower.ends_with(".sha256sum")
        || name_lower.ends_with(".sha256.txt")
        || name_lower.ends_with(".sig")
        || name_lower.ends_with(".minisig")
        || name_lower.ends_with(".asc")
        || name_lower == "sha256sums"
        || name_lower == "sha256sums.txt"
        || name_lower == "checksums.sha256"
}

fn release_matches_version(release: &GitHubRelease, requested: &str, engine: RuntimeEngineKind) -> bool {
    let req = requested.trim().trim_start_matches('v');
    let tag = release.tag_name.trim();
    let tag_no_v = tag.trim_start_matches('v');
    if tag == requested || tag_no_v == req {
        return true;
    }
    let engine_prefix = format!("{}-", engine.as_str());
    let engine_slash = format!("{}/", engine.as_str());
    if let Some(rest) = tag.strip_prefix(&engine_prefix).or_else(|| tag.strip_prefix(&engine_slash)) {
        if rest.trim_start_matches('v') == req {
            return true;
        }
    }
    release
        .assets
        .iter()
        .any(|a| a.name.contains(req))
}

fn extract_version_from_release(release: &GitHubRelease, engine: RuntimeEngineKind) -> String {
    let tag = release.tag_name.trim();
    let engine_prefix = format!("{}-", engine.as_str());
    let engine_slash = format!("{}/", engine.as_str());
    let stripped = tag
        .strip_prefix(&engine_prefix)
        .or_else(|| tag.strip_prefix(&engine_slash))
        .unwrap_or(tag)
        .trim_start_matches('v');
    if stripped.is_empty() {
        tag.to_string()
    } else {
        stripped.to_string()
    }
}

pub fn select_runtime_release_asset(
    releases: &[GitHubRelease],
    engine: RuntimeEngineKind,
    requested_version: Option<&str>,
    target_os: &str,
    target_arch: &str,
) -> Result<ResolvedRuntimeAsset, RuntimeError> {
    let engine_aliases = engine.asset_aliases();
    let os_list = os_tokens(target_os);
    let arch_list = arch_tokens(target_arch);

    for release in releases {
        if release.draft {
            continue;
        }
        if let Some(req) = requested_version {
            if !release_matches_version(release, req, engine) {
                continue;
            }
        }

        for asset in &release.assets {
            let lower = asset.name.to_ascii_lowercase();
            if is_sidecar_asset(&lower) {
                continue;
            }
            let engine_hit = engine_aliases.iter().any(|tok| lower.contains(tok));
            let os_hit = os_list.iter().any(|tok| lower.contains(tok));
            let arch_hit = arch_list.iter().any(|tok| lower.contains(tok));

            if !(engine_hit && os_hit && arch_hit) {
                continue;
            }

            let version = requested_version
                .map(|v| v.trim().trim_start_matches('v').to_string())
                .unwrap_or_else(|| extract_version_from_release(release, engine));

            let sha256 = asset.digest.as_deref().and_then(normalize_sha256_hex);
            let sha256_url = release
                .assets
                .iter()
                .find(|candidate| {
                    let c_lower = candidate.name.to_ascii_lowercase();
                    c_lower == format!("{lower}.sha256")
                        || c_lower == format!("{lower}.sha256sum")
                        || c_lower == format!("{lower}.sha256.txt")
                        || c_lower == "sha256sums"
                        || c_lower == "sha256sums.txt"
                        || c_lower == "checksums.sha256"
                })
                .map(|c| c.browser_download_url.clone());

            return Ok(ResolvedRuntimeAsset {
                engine,
                version,
                asset_name: asset.name.clone(),
                download_url: asset.browser_download_url.clone(),
                sha256,
                sha256_url,
            });
        }
    }

    Err(RuntimeError::AssetNotFound {
        engine,
        os: target_os.to_string(),
        arch: target_arch.to_string(),
    })
}

fn stage_downloaded_artifact(
    tmp_path: &Path,
    staging_dir: &Path,
    engine: RuntimeEngineKind,
    asset_name: &str,
    target_os: &str,
) -> Result<(), RuntimeError> {
    let lower = asset_name.to_ascii_lowercase();
    if lower.ends_with(".tar.gz") || lower.ends_with(".tgz") {
        let file = File::open(tmp_path)?;
        let decoder = GzDecoder::new(file);
        extract_ustar(decoder, staging_dir)?;
    } else if lower.ends_with(".gz") {
        let target_name = asset_name
            .strip_suffix(".gz")
            .unwrap_or_else(|| engine.primary_filenames(target_os)[0]);
        let sanitized_name = Path::new(target_name)
            .file_name()
            .and_then(|s| s.to_str())
            .unwrap_or_else(|| engine.primary_filenames(target_os)[0]);
        let dst = staging_dir.join(sanitized_name);
        let file = File::open(tmp_path)?;
        let mut decoder = GzDecoder::new(file);
        let mut out = File::create(&dst)?;
        io::copy(&mut decoder, &mut out)?;
        set_executable_permissions_if_needed(&dst, engine);
    } else {
        let primary_name = engine.primary_filenames(target_os)[0];
        let dst = staging_dir.join(primary_name);
        fs::copy(tmp_path, &dst)?;
        set_executable_permissions_if_needed(&dst, engine);
    }

    Ok(())
}

fn extract_ustar<R: Read>(mut reader: R, dest_dir: &Path) -> Result<(), RuntimeError> {
    let mut header = [0u8; 512];
    loop {
        match reader.read_exact(&mut header) {
            Ok(()) => {}
            Err(err) if err.kind() == io::ErrorKind::UnexpectedEof => break,
            Err(err) => return Err(err.into()),
        }
        if header.iter().all(|&b| b == 0) {
            break;
        }

        let name_end = header[..100].iter().position(|&b| b == 0).unwrap_or(100);
        let raw_name = String::from_utf8_lossy(&header[..name_end]).into_owned();
        let size_end = header[124..136]
            .iter()
            .position(|&b| b == 0 || b == b' ')
            .unwrap_or(12);
        let size_str = std::str::from_utf8(&header[124..124 + size_end])
            .unwrap_or("0")
            .trim();
        let size = usize::from_str_radix(size_str, 8).unwrap_or(0);
        let typeflag = header[156];

        let mut payload = vec![0u8; size];
        if size > 0 {
            reader.read_exact(&mut payload)?;
        }
        let remainder = size % 512;
        if remainder != 0 {
            let mut pad = [0u8; 512];
            reader.read_exact(&mut pad[..(512 - remainder)])?;
        }

        let safe_rel = sanitize_relative_archive_path(&raw_name);
        let Some(rel_path) = safe_rel else {
            continue;
        };

        let out_path = dest_dir.join(&rel_path);
        if typeflag == b'5' {
            fs::create_dir_all(&out_path)?;
        } else if typeflag == b'0' || typeflag == 0 {
            if let Some(parent) = out_path.parent() {
                fs::create_dir_all(parent)?;
            }
            fs::write(&out_path, &payload)?;
            #[cfg(unix)]
            {
                use std::os::unix::fs::PermissionsExt;
                let mode_end = header[100..108]
                    .iter()
                    .position(|&b| b == 0 || b == b' ')
                    .unwrap_or(8);
                let mode_str = std::str::from_utf8(&header[100..100 + mode_end])
                    .unwrap_or("755")
                    .trim();
                let mode = u32::from_str_radix(mode_str, 8).unwrap_or(0o755);
                let _ = fs::set_permissions(&out_path, fs::Permissions::from_mode(mode | 0o700));
            }
        }
    }
    Ok(())
}

fn sanitize_relative_archive_path(raw: &str) -> Option<PathBuf> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return None;
    }
    let mut clean = PathBuf::new();
    for comp in Path::new(trimmed).components() {
        match comp {
            Component::Normal(part) => clean.push(part),
            Component::CurDir => {}
            Component::ParentDir | Component::RootDir | Component::Prefix(_) => return None,
        }
    }
    if clean.as_os_str().is_empty() {
        None
    } else {
        Some(clean)
    }
}

fn set_executable_permissions_if_needed(path: &Path, engine: RuntimeEngineKind) {
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let mode = if engine.is_shared_library() {
            0o644
        } else {
            0o755
        };
        let _ = fs::set_permissions(path, fs::Permissions::from_mode(mode));
    }
    #[cfg(not(unix))]
    {
        let _ = (path, engine);
    }
}

fn find_primary_binary_in_dir(
    dir: &Path,
    engine: RuntimeEngineKind,
    target_os: &str,
) -> Option<PathBuf> {
    if !dir.is_dir() {
        return None;
    }
    let candidates = engine.primary_filenames(target_os);
    for name in candidates {
        let direct = dir.join(name);
        if direct.is_file() {
            return Some(direct);
        }
        let in_bin = dir.join("bin").join(name);
        if in_bin.is_file() {
            return Some(in_bin);
        }
        let in_lib = dir.join("lib").join(name);
        if in_lib.is_file() {
            return Some(in_lib);
        }
    }

    for entry in walkdir::WalkDir::new(dir).max_depth(3).into_iter().flatten() {
        if entry.file_type().is_file() {
            let fname = entry.file_name().to_string_lossy();
            if candidates.iter().any(|c| *c == fname.as_ref()) {
                return Some(entry.into_path());
            }
        }
    }

    None
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::{routing::get, Json, Router};
    use tokio::net::TcpListener;

    fn temp_runtime_root(prefix: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("{prefix}-{}", uuid::Uuid::new_v4()));
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    async fn spawn_mock_server(router: Router) -> (String, tokio::task::JoinHandle<()>) {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        let handle = tokio::spawn(async move {
            axum::serve(listener, router).await.unwrap();
        });
        (format!("http://{}", addr), handle)
    }

    fn sha256_hex(bytes: &[u8]) -> String {
        let mut hasher = Sha256::new();
        hasher.update(bytes);
        hex::encode(hasher.finalize())
    }

    #[test]
    fn github_asset_selection_filters_os_arch_and_ignores_sidecars() {
        let releases = vec![
            GitHubRelease {
                tag_name: "llama_cpp-v99.0.0".to_string(),
                name: None,
                prerelease: false,
                draft: true,
                body: None,
                published_at: None,
                assets: vec![GitHubReleaseAsset {
                    name: "llama_cpp-linux-x86_64.tar.gz".to_string(),
                    browser_download_url: "https://example.invalid/draft".to_string(),
                    size: 100,
                    digest: None,
                }],
            },
            GitHubRelease {
                tag_name: "llama_cpp-v1.2.3".to_string(),
                name: None,
                prerelease: false,
                draft: false,
                body: None,
                published_at: None,
                assets: vec![
                    GitHubReleaseAsset {
                        name: "llama_cpp-linux-x86_64.tar.gz.sha256".to_string(),
                        browser_download_url: "https://example.invalid/linux.sha256".to_string(),
                        size: 64,
                        digest: None,
                    },
                    GitHubReleaseAsset {
                        name: "llama_cpp-macos-aarch64.tar.gz".to_string(),
                        browser_download_url: "https://example.invalid/macos-arm64".to_string(),
                        size: 200,
                        digest: None,
                    },
                    GitHubReleaseAsset {
                        name: "llama_cpp-linux-x86_64.tar.gz".to_string(),
                        browser_download_url: "https://example.invalid/linux-x86_64".to_string(),
                        size: 300,
                        digest: Some(format!("sha256:{}", "a".repeat(64))),
                    },
                ],
            },
        ];

        let linux = select_runtime_release_asset(
            &releases,
            RuntimeEngineKind::LlamaCpp,
            None,
            "linux",
            "x86_64",
        )
        .expect("select linux x86_64 asset");
        assert_eq!(linux.version, "1.2.3");
        assert_eq!(linux.asset_name, "llama_cpp-linux-x86_64.tar.gz");
        assert_eq!(linux.download_url, "https://example.invalid/linux-x86_64");
        assert_eq!(linux.sha256.as_deref(), Some("a".repeat(64).as_str()));
        assert_eq!(
            linux.sha256_url.as_deref(),
            Some("https://example.invalid/linux.sha256")
        );

        let mac = select_runtime_release_asset(
            &releases,
            RuntimeEngineKind::LlamaCpp,
            Some("1.2.3"),
            "macos",
            "aarch64",
        )
        .expect("select macos aarch64 asset");
        assert_eq!(mac.download_url, "https://example.invalid/macos-arm64");

        let missing = select_runtime_release_asset(
            &releases,
            RuntimeEngineKind::LlamaCpp,
            None,
            "windows",
            "x86_64",
        );
        assert!(matches!(missing, Err(RuntimeError::AssetNotFound { .. })));
    }

    #[tokio::test]
    async fn sha256_mismatch_rejects_and_cleans_temp_file() {
        let root = temp_runtime_root("oorty-runtime-mismatch");
        let manager = RuntimeManager::with_root(&root);
        let payload = b"corrupted-binary-payload".to_vec();
        let wrong_sha = "f".repeat(64);

        let router = Router::new().route(
            "/bin",
            get({
                let payload = payload.clone();
                move || {
                    let payload = payload.clone();
                    async move { payload }
                }
            }),
        );
        let (base_url, handle) = spawn_mock_server(router).await;

        let spec = RuntimeInstallSpec {
            engine: RuntimeEngineKind::Bore,
            version: "0.5.0".to_string(),
            asset_name: "bore".to_string(),
            download_url: format!("{base_url}/bin"),
            expected_sha256: wrong_sha.clone(),
        };

        let err = manager
            .install_spec_with_probe(&spec, &FnHealthProbe::new(|_, _| Ok(())))
            .await
            .unwrap_err();
        handle.abort();

        assert!(matches!(
            err,
            RuntimeError::ChecksumMismatch {
                engine: RuntimeEngineKind::Bore,
                ..
            }
        ));

        let tmp_dir = manager.engine_dir(RuntimeEngineKind::Bore).join(".tmp");
        let leftovers: Vec<_> = fs::read_dir(&tmp_dir)
            .unwrap()
            .filter_map(Result::ok)
            .collect();
        assert!(leftovers.is_empty(), "temp file must be deleted on mismatch");
        assert!(manager.resolve_active_binary(RuntimeEngineKind::Bore).is_none());

        let _ = fs::remove_dir_all(&root);
    }

    #[tokio::test]
    async fn installs_and_auto_rolls_back_when_healthcheck_fails() {
        let root = temp_runtime_root("oorty-runtime-rollback");
        let manager = RuntimeManager::with_root(&root);

        let v1_bytes = b"#!/bin/sh\necho v1\n".to_vec();
        let v1_sha = sha256_hex(&v1_bytes);
        let v2_bytes = b"#!/bin/sh\necho v2-broken\n".to_vec();
        let v2_sha = sha256_hex(&v2_bytes);

        // Rewrite relative download URLs using the actual bound address.
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        let base_url = format!("http://{}", addr);
        let router_abs = Router::new()
            .route(
                "/repos/Sednium-Technologies/OORTY/releases",
                get({
                    let base_url = base_url.clone();
                    let v1_sha = v1_sha.clone();
                    let v2_sha = v2_sha.clone();
                    move || {
                        let base_url = base_url.clone();
                        let v1_sha = v1_sha.clone();
                        let v2_sha = v2_sha.clone();
                        async move {
                            let os = current_os();
                            let arch = current_arch();
                            Json(vec![
                                GitHubRelease {
                                    tag_name: "bore-v2.0.0".to_string(),
                                    name: None,
                                    prerelease: false,
                                    draft: false,
                                    body: None,
                                    published_at: None,
                                    assets: vec![GitHubReleaseAsset {
                                        name: format!("bore-{os}-{arch}"),
                                        browser_download_url: format!("{base_url}/download/v2"),
                                        size: 20,
                                        digest: Some(format!("sha256:{v2_sha}")),
                                    }],
                                },
                                GitHubRelease {
                                    tag_name: "bore-v1.0.0".to_string(),
                                    name: None,
                                    prerelease: false,
                                    draft: false,
                                    body: None,
                                    published_at: None,
                                    assets: vec![GitHubReleaseAsset {
                                        name: format!("bore-{os}-{arch}"),
                                        browser_download_url: format!("{base_url}/download/v1"),
                                        size: 16,
                                        digest: Some(format!("sha256:{v1_sha}")),
                                    }],
                                },
                            ])
                        }
                    }
                }),
            )
            .route(
                "/download/v1",
                get({
                    let v1_bytes = v1_bytes.clone();
                    move || {
                        let v1_bytes = v1_bytes.clone();
                        async move { v1_bytes }
                    }
                }),
            )
            .route(
                "/download/v2",
                get({
                    let v2_bytes = v2_bytes.clone();
                    move || {
                        let v2_bytes = v2_bytes.clone();
                        async move { v2_bytes }
                    }
                }),
            );
        let handle = tokio::spawn(async move {
            axum::serve(listener, router_abs).await.unwrap();
        });

        let receipt_v1 = manager
            .install_from_github_with_probe(
                &base_url,
                "Sednium-Technologies/OORTY",
                RuntimeEngineKind::Bore,
                Some("1.0.0"),
                &FnHealthProbe::new(|_, _| Ok(())),
            )
            .await
            .expect("v1 install should succeed");
        assert_eq!(receipt_v1.version, "1.0.0");
        assert!(Path::new(&receipt_v1.binary_path).is_file());

        let err_v2 = manager
            .install_from_github_with_probe(
                &base_url,
                "Sednium-Technologies/OORTY",
                RuntimeEngineKind::Bore,
                Some("2.0.0"),
                &FnHealthProbe::new(|_, _| Err("segfault on startup".to_string())),
            )
            .await
            .unwrap_err();
        handle.abort();

        match err_v2 {
            RuntimeError::HealthCheckFailed {
                version,
                rolled_back_to,
                ..
            } => {
                assert_eq!(version, "2.0.0");
                assert_eq!(rolled_back_to.as_deref(), Some("1.0.0"));
            }
            other => panic!("Expected HealthCheckFailed, got {other:?}"),
        }

        let status = manager.status(RuntimeEngineKind::Bore);
        assert!(status.installed);
        assert_eq!(status.active_version.as_deref(), Some("1.0.0"));
        assert!(!status.healthy);
        assert!(status
            .last_error
            .as_deref()
            .unwrap_or("")
            .contains("auto-rolled back to 1.0.0"));
        assert_eq!(
            manager
                .resolve_active_binary(RuntimeEngineKind::Bore)
                .as_deref(),
            Some(Path::new(&receipt_v1.binary_path))
        );
        assert!(!manager.version_dir(RuntimeEngineKind::Bore, "2.0.0").unwrap().exists());

        let _ = fs::remove_dir_all(&root);
    }
}
