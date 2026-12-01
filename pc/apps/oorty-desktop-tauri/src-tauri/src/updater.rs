use base64::Engine as _;
use minisign_verify::{PublicKey, Signature};
use oorty_services::runtime::{parse_sha256_text, GitHubRelease, GitHubReleaseAsset};
use oorty_services::DatabaseService;
use semver::Version;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::collections::HashSet;
use std::fs;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use tauri::{AppHandle, Emitter};

pub const DEFAULT_GITHUB_API_BASE: &str = "https://api.github.com";
const CONFIG_SETTING_KEY: &str = "updater.release_config";
const SKIPPED_VERSIONS_KEY: &str = "updater.skipped_versions";
const PENDING_NOTES_KEY: &str = "updater.pending_release_notes";

/// Placeholder Minisign public key (matches Tauri's test vector; replace with Sednium's
/// production Minisign public key via `OORTY_UPDATER_PUBKEY` or `tauri.conf.json` at release time).
pub const PLACEHOLDER_MINISIGN_PUBKEY: &str =
    "untrusted comment: placeholder minisign public key - replace for production\nRWQf6LRCGA9i53mlYecO4IzT51TGPpvWucNSCh1CBM0QTaLn73Y7GFO3";
const PLACEHOLDER_MINISIGN_KEY_LINE: &str =
    "RWQf6LRCGA9i53mlYecO4IzT51TGPpvWucNSCh1CBM0QTaLn73Y7GFO3";
const TAURI_CONF_JSON: &str = include_str!("../tauri.conf.json");

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum ReleaseUpdateChannel {
    Stable,
    Prerelease,
}

impl ReleaseUpdateChannel {
    pub fn to_electron_channel(self) -> &'static str {
        match self {
            Self::Stable => "stable",
            Self::Prerelease => "preview",
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReleaseUpdateConfig {
    pub repo_slug: String,
    pub channel: ReleaseUpdateChannel,
    pub auto_check: bool,
    #[serde(default)]
    pub allow_custom_fork_sha256: bool,
}

impl Default for ReleaseUpdateConfig {
    fn default() -> Self {
        Self {
            repo_slug: oorty_core::DEFAULT_GITHUB_REPO.to_string(),
            channel: ReleaseUpdateChannel::Stable,
            auto_check: true,
            allow_custom_fork_sha256: false,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PostUpdateReleaseNotesPayload {
    pub version: String,
    pub title: String,
    pub markdown: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub release_date: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "kebab-case")]
pub enum UpdateCheckResultPayload {
    UpToDate {
        #[serde(rename = "currentVersion")]
        current_version: String,
    },
    Available {
        version: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        channel: Option<String>,
        #[serde(rename = "releaseNotes", default, skip_serializing_if = "Option::is_none")]
        release_notes: Option<PostUpdateReleaseNotesPayload>,
    },
    Downloading {
        version: String,
    },
    AlreadyDownloading {
        version: String,
        progress: String,
    },
    Ready {
        version: String,
    },
    Error {
        message: String,
    },
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "kebab-case")]
pub enum UpdateStatePayload {
    Idle {
        enabled: bool,
    },
    Checking {
        enabled: bool,
    },
    UpdateAvailable {
        enabled: bool,
        version: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        channel: Option<String>,
        #[serde(rename = "releaseNotes", default, skip_serializing_if = "Option::is_none")]
        release_notes: Option<PostUpdateReleaseNotesPayload>,
    },
    DownloadProgress {
        enabled: bool,
        progress: String,
        #[serde(rename = "transferredBytes", default, skip_serializing_if = "Option::is_none")]
        transferred_bytes: Option<u64>,
        #[serde(rename = "totalBytes", default, skip_serializing_if = "Option::is_none")]
        total_bytes: Option<u64>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        version: Option<String>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        channel: Option<String>,
        #[serde(rename = "releaseNotes", default, skip_serializing_if = "Option::is_none")]
        release_notes: Option<PostUpdateReleaseNotesPayload>,
    },
    UpdateDownloaded {
        enabled: bool,
        version: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        channel: Option<String>,
        #[serde(rename = "releaseNotes", default, skip_serializing_if = "Option::is_none")]
        release_notes: Option<PostUpdateReleaseNotesPayload>,
    },
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum VerificationPolicy {
    Minisign {
        signature_url: String,
    },
    Sha256 {
        expected_sha256: Option<String>,
        sha256_url: Option<String>,
    },
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum VerifiedDigestOrSig {
    Minisign { signature: String },
    Sha256 { expected_hex: String },
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ResolvedReleaseUpdate {
    pub version: String,
    pub prerelease: bool,
    pub channel: ReleaseUpdateChannel,
    pub asset_name: String,
    pub download_url: String,
    pub verification: VerificationPolicy,
    pub release_notes: Option<PostUpdateReleaseNotesPayload>,
}

#[derive(Debug, Clone)]
pub struct DownloadedUpdate {
    pub version: String,
    pub channel: ReleaseUpdateChannel,
    pub file_path: PathBuf,
    pub file_sha256: String,
    pub release_notes: Option<PostUpdateReleaseNotesPayload>,
}

#[derive(Debug, thiserror::Error)]
pub enum UpdaterError {
    #[error("Invalid repository slug '{0}': expected 'owner/repo'")]
    InvalidRepoSlug(String),

    #[error("Default repository {0} requires a Minisign .sig asset; unsigned or SHA-256-only releases are rejected")]
    SignatureRequiredForDefaultRepo(String),

    #[error("Release asset '{0}' has no valid Minisign .sig signature (enable allowCustomForkSha256 on a custom fork to allow SHA-256 verification)")]
    SignatureRequired(String),

    #[error("Release asset '{0}' has neither a Minisign .sig nor a SHA-256 checksum")]
    MissingVerification(String),

    #[error("Minisign signature verification failed: {0}")]
    SignatureInvalid(String),

    #[error("SHA-256 checksum mismatch: expected {expected}, got {actual}")]
    ChecksumMismatch { expected: String, actual: String },

    #[error("No compatible installer asset found for {os}/{arch} in release {version}")]
    AssetNotFound {
        version: String,
        os: String,
        arch: String,
    },

    #[error("HTTP error: {0}")]
    Http(String),

    #[error("I/O error: {0}")]
    Io(#[from] std::io::Error),
}

pub trait UpdateEventEmitter: Send + Sync {
    fn emit_state(&self, payload: &UpdateStatePayload);
    fn emit_check_result(&self, payload: &UpdateCheckResultPayload);
    fn emit_ready(&self, version: &str);
    fn emit_post_update_release_notes(&self, payload: &PostUpdateReleaseNotesPayload);
}

pub struct TauriUpdateEmitter {
    app: AppHandle,
}

impl TauriUpdateEmitter {
    pub fn new(app: AppHandle) -> Self {
        Self { app }
    }
}

impl UpdateEventEmitter for TauriUpdateEmitter {
    fn emit_state(&self, payload: &UpdateStatePayload) {
        let _ = self.app.emit("oorty:update-state", payload);
    }

    fn emit_check_result(&self, payload: &UpdateCheckResultPayload) {
        let _ = self.app.emit("oorty:update-check-result", payload);
    }

    fn emit_ready(&self, version: &str) {
        let _ = self.app.emit("oorty:update-ready", version);
    }

    fn emit_post_update_release_notes(&self, payload: &PostUpdateReleaseNotesPayload) {
        let _ = self.app.emit("oorty:post-update-release-notes", payload);
    }
}

pub fn is_default_repo(repo_slug: &str) -> bool {
    repo_slug
        .trim()
        .eq_ignore_ascii_case(oorty_core::DEFAULT_GITHUB_REPO)
}

pub fn validate_repo_slug(repo_slug: &str) -> Result<String, UpdaterError> {
    let trimmed = repo_slug.trim().trim_matches('/');
    let Some((owner, repo)) = trimmed.split_once('/') else {
        return Err(UpdaterError::InvalidRepoSlug(repo_slug.to_string()));
    };
    let valid_part = |part: &str| {
        !part.is_empty()
            && !part.contains('/')
            && !part.contains("..")
            && part
                .chars()
                .all(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | '.'))
    };
    if !valid_part(owner) || !valid_part(repo) {
        return Err(UpdaterError::InvalidRepoSlug(repo_slug.to_string()));
    }
    Ok(format!("{owner}/{repo}"))
}

fn current_os() -> &'static str {
    if cfg!(target_os = "windows") {
        "windows"
    } else if cfg!(target_os = "macos") {
        "macos"
    } else {
        "linux"
    }
}

fn current_arch() -> &'static str {
    if cfg!(target_arch = "aarch64") {
        "aarch64"
    } else if cfg!(target_arch = "x86_64") {
        "x86_64"
    } else {
        std::env::consts::ARCH
    }
}

fn asset_matches_arch(lower: &str, arch: &str) -> bool {
    match arch {
        "aarch64" | "arm64" => {
            lower.contains("aarch64") || lower.contains("arm64") || lower.contains("universal")
        }
        _ => {
            lower.contains("x86_64")
                || lower.contains("amd64")
                || lower.contains("x64")
                || lower.contains("universal")
        }
    }
}

fn is_ignored_sidecar(lower: &str) -> bool {
    lower.ends_with(".sig")
        || lower.ends_with(".minisig")
        || lower.ends_with(".sha256")
        || lower.ends_with(".sha256sum")
        || lower.ends_with(".sha256.txt")
        || lower.ends_with(".asc")
        || lower.ends_with(".json")
        || lower == "sha256sums"
        || lower == "sha256sums.txt"
        || lower == "checksums.sha256"
}

fn installer_priority(lower: &str, os: &str, arch: &str) -> Option<u8> {
    if is_ignored_sidecar(lower) || !asset_matches_arch(lower, arch) {
        return None;
    }
    match os {
        "linux" => {
            if lower.ends_with(".appimage") {
                Some(1)
            } else if lower.ends_with(".deb") {
                Some(2)
            } else if lower.ends_with(".rpm") {
                Some(3)
            } else if lower.ends_with(".tar.gz") && lower.contains("linux") {
                Some(4)
            } else {
                None
            }
        }
        "macos" => {
            if lower.ends_with(".app.tar.gz") {
                Some(1)
            } else if lower.ends_with(".dmg") {
                Some(2)
            } else if lower.ends_with(".tar.gz") && (lower.contains("macos") || lower.contains("darwin")) {
                Some(3)
            } else {
                None
            }
        }
        "windows" => {
            if lower.ends_with("-setup.exe") || lower.ends_with(".nsis.zip") {
                Some(1)
            } else if lower.ends_with(".msi") || lower.ends_with(".msi.zip") {
                Some(2)
            } else if lower.ends_with(".exe") {
                Some(3)
            } else {
                None
            }
        }
        _ => None,
    }
}

fn normalize_sha256_digest(raw: &str) -> Option<String> {
    let trimmed = raw
        .trim()
        .strip_prefix("sha256:")
        .or_else(|| raw.trim().strip_prefix("SHA256:"))
        .unwrap_or(raw.trim())
        .trim();
    if trimmed.len() == 64 && trimmed.bytes().all(|b| b.is_ascii_hexdigit()) {
        Some(trimmed.to_ascii_lowercase())
    } else {
        None
    }
}

fn find_sig_asset<'a>(assets: &'a [GitHubReleaseAsset], target_name: &str) -> Option<&'a GitHubReleaseAsset> {
    let lower_sig = format!("{}.sig", target_name.to_ascii_lowercase());
    let lower_minisig = format!("{}.minisig", target_name.to_ascii_lowercase());
    assets.iter().find(|a| {
        let l = a.name.to_ascii_lowercase();
        l == lower_sig || l == lower_minisig
    })
}

fn find_sha256_asset<'a>(
    assets: &'a [GitHubReleaseAsset],
    target_name: &str,
) -> Option<&'a GitHubReleaseAsset> {
    let lower = target_name.to_ascii_lowercase();
    assets.iter().find(|a| {
        let l = a.name.to_ascii_lowercase();
        l == format!("{lower}.sha256")
            || l == format!("{lower}.sha256sum")
            || l == format!("{lower}.sha256.txt")
            || l == "sha256sums"
            || l == "sha256sums.txt"
            || l == "checksums.sha256"
    })
}

pub fn resolve_release_from_list(
    releases: &[GitHubRelease],
    config: &ReleaseUpdateConfig,
    current_version: &Version,
    target_os: &str,
    target_arch: &str,
) -> Result<Option<ResolvedReleaseUpdate>, UpdaterError> {
    let repo_slug = validate_repo_slug(&config.repo_slug)?;
    let default_repo = is_default_repo(&repo_slug);

    let mut best: Option<(Version, &GitHubRelease)> = None;
    for release in releases {
        if release.draft {
            continue;
        }
        if config.channel == ReleaseUpdateChannel::Stable && release.prerelease {
            continue;
        }
        let ver_str = release.tag_name.trim().trim_start_matches('v');
        let Ok(ver) = Version::parse(ver_str) else {
            continue;
        };
        if ver <= *current_version {
            continue;
        }
        match &best {
            Some((best_ver, _)) if ver <= *best_ver => {}
            _ => best = Some((ver, release)),
        }
    }

    let Some((version, release)) = best else {
        return Ok(None);
    };

    let mut matched_assets: Vec<(u8, &GitHubReleaseAsset)> = release
        .assets
        .iter()
        .filter_map(|asset| {
            let lower = asset.name.to_ascii_lowercase();
            installer_priority(&lower, target_os, target_arch).map(|prio| (prio, asset))
        })
        .collect();
    matched_assets.sort_by_key(|(prio, _)| *prio);

    let (_, asset) = matched_assets
        .into_iter()
        .next()
        .ok_or_else(|| UpdaterError::AssetNotFound {
            version: version.to_string(),
            os: target_os.to_string(),
            arch: target_arch.to_string(),
        })?;

    let sig_asset = find_sig_asset(&release.assets, &asset.name);
    let inline_sha256 = asset.digest.as_deref().and_then(normalize_sha256_digest);
    let sha256_asset = find_sha256_asset(&release.assets, &asset.name);

    let verification = if default_repo {
        // Security invariant: default repository MUST enforce Minisign verification
        // regardless of allowCustomForkSha256.
        let sig = sig_asset
            .ok_or_else(|| UpdaterError::SignatureRequiredForDefaultRepo(repo_slug.clone()))?;
        VerificationPolicy::Minisign {
            signature_url: sig.browser_download_url.clone(),
        }
    } else if let Some(sig) = sig_asset {
        VerificationPolicy::Minisign {
            signature_url: sig.browser_download_url.clone(),
        }
    } else if config.allow_custom_fork_sha256 {
        if inline_sha256.is_none() && sha256_asset.is_none() {
            return Err(UpdaterError::MissingVerification(asset.name.clone()));
        }
        VerificationPolicy::Sha256 {
            expected_sha256: inline_sha256,
            sha256_url: sha256_asset.map(|a| a.browser_download_url.clone()),
        }
    } else {
        return Err(UpdaterError::SignatureRequired(asset.name.clone()));
    };

    let release_notes = release.body.as_ref().map(|body| PostUpdateReleaseNotesPayload {
        version: version.to_string(),
        title: release
            .name
            .clone()
            .filter(|n| !n.trim().is_empty())
            .unwrap_or_else(|| format!("Oorty v{}", version)),
        markdown: body.clone(),
        release_date: release.published_at.clone(),
    });

    Ok(Some(ResolvedReleaseUpdate {
        version: version.to_string(),
        prerelease: release.prerelease,
        channel: if release.prerelease {
            ReleaseUpdateChannel::Prerelease
        } else {
            ReleaseUpdateChannel::Stable
        },
        asset_name: asset.name.clone(),
        download_url: asset.browser_download_url.clone(),
        verification,
        release_notes,
    }))
}

fn decode_minisign_text(raw_or_b64: &str) -> Result<String, UpdaterError> {
    let trimmed = raw_or_b64.trim();
    if trimmed.starts_with("untrusted comment:") {
        return Ok(trimmed.to_string());
    }
    let decoded = base64::engine::general_purpose::STANDARD
        .decode(trimmed)
        .map_err(|e| UpdaterError::SignatureInvalid(format!("Invalid base64 encoding: {e}")))?;
    String::from_utf8(decoded)
        .map_err(|_| UpdaterError::SignatureInvalid("Minisign payload is not valid UTF-8".into()))
}

pub fn verify_minisign_bytes(
    bytes: &[u8],
    signature_raw_or_b64: &str,
    pubkey_raw_or_b64: &str,
) -> Result<(), UpdaterError> {
    let pubkey_text = decode_minisign_text(pubkey_raw_or_b64)?;
    let sig_text = decode_minisign_text(signature_raw_or_b64)?;

    let pubkey = PublicKey::decode(&pubkey_text)
        .map_err(|e| UpdaterError::SignatureInvalid(format!("Invalid Minisign public key: {e}")))?;
    let signature = Signature::decode(&sig_text)
        .map_err(|e| UpdaterError::SignatureInvalid(format!("Invalid Minisign signature: {e}")))?;

    pubkey
        .verify(bytes, &signature, true)
        .map_err(|e| UpdaterError::SignatureInvalid(format!("Signature verification failed: {e}")))
}

pub fn verify_sha256_bytes(bytes: &[u8], expected_hex: &str) -> Result<String, UpdaterError> {
    let expected = normalize_sha256_digest(expected_hex).ok_or_else(|| {
        UpdaterError::SignatureInvalid(format!("Invalid SHA-256 digest '{expected_hex}'"))
    })?;
    let mut hasher = Sha256::new();
    hasher.update(bytes);
    let actual = hex::encode(hasher.finalize());
    if actual != expected {
        return Err(UpdaterError::ChecksumMismatch { expected, actual });
    }
    Ok(actual)
}

fn extract_tauri_conf_updater_pubkey(conf_json: &str) -> Option<String> {
    let parsed: serde_json::Value = serde_json::from_str(conf_json).ok()?;
    parsed
        .pointer("/plugins/updater/pubkey")
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string)
}

fn resolve_updater_pubkey_with_sources(
    runtime_env: Option<String>,
    compile_env: Option<&str>,
    tauri_conf_json: &str,
) -> String {
    if let Some(key) = runtime_env.map(|v| v.trim().to_string()).filter(|v| !v.is_empty()) {
        return key;
    }
    if let Some(key) = compile_env.map(str::trim).filter(|v| !v.is_empty()) {
        return key.to_string();
    }
    if let Some(key) = extract_tauri_conf_updater_pubkey(tauri_conf_json) {
        return key;
    }
    PLACEHOLDER_MINISIGN_PUBKEY.to_string()
}

pub fn resolve_updater_pubkey() -> String {
    resolve_updater_pubkey_with_sources(
        std::env::var("OORTY_UPDATER_PUBKEY").ok(),
        option_env!("OORTY_UPDATER_PUBKEY"),
        TAURI_CONF_JSON,
    )
}

pub fn is_placeholder_updater_key(pubkey_raw_or_b64: &str) -> bool {
    let Ok(decoded) = decode_minisign_text(pubkey_raw_or_b64) else {
        return false;
    };
    decoded
        .lines()
        .map(str::trim)
        .any(|line| line == PLACEHOLDER_MINISIGN_KEY_LINE)
}

fn allow_placeholder_updater_key_from_env() -> bool {
    cfg!(test)
        || std::env::var("OORTY_ALLOW_PLACEHOLDER_UPDATER_KEY")
            .ok()
            .map(|v| {
                let t = v.trim();
                t == "1" || t.eq_ignore_ascii_case("true")
            })
            .unwrap_or(false)
}

pub fn ensure_updater_key_allowed_for_repo(
    repo_slug: &str,
    pubkey: &str,
    allow_placeholder: bool,
) -> Result<(), String> {
    if is_default_repo(repo_slug) && !allow_placeholder && is_placeholder_updater_key(pubkey) {
        return Err(format!(
            "Refusing update from {} using the placeholder Minisign public key; configure OORTY_UPDATER_PUBKEY or plugins.updater.pubkey in tauri.conf.json",
            repo_slug
        ));
    }
    Ok(())
}

pub fn default_updates_dir() -> PathBuf {
    if let Some(override_dir) = std::env::var_os("OORTY_UPDATES_DIR") {
        let p = PathBuf::from(override_dir);
        if !p.as_os_str().is_empty() {
            return p;
        }
    }
    if let Some(home) = oorty_core::get_home_dir() {
        return home.join(".oorty").join("updates");
    }
    if let Ok(app_dir) = oorty_core::get_app_data_dir() {
        return app_dir.join("updates");
    }
    std::env::temp_dir().join("oorty-updates")
}

pub struct UpdaterManager {
    db: Arc<DatabaseService>,
    github_api_base: String,
    minisign_pubkey: String,
    current_version: Version,
    updates_dir: PathBuf,
    state: Mutex<UpdateStatePayload>,
    pending_update: Mutex<Option<ResolvedReleaseUpdate>>,
    downloaded_update: Mutex<Option<DownloadedUpdate>>,
    cancel_flag: Arc<AtomicBool>,
}

impl UpdaterManager {
    pub fn new(db: Arc<DatabaseService>) -> Self {
        let minisign_pubkey = resolve_updater_pubkey();
        let current_version =
            Version::parse(env!("CARGO_PKG_VERSION")).unwrap_or_else(|_| Version::new(0, 0, 0));

        Self::with_options(
            db,
            DEFAULT_GITHUB_API_BASE.to_string(),
            minisign_pubkey,
            current_version,
        )
    }

    pub fn with_options(
        db: Arc<DatabaseService>,
        github_api_base: String,
        minisign_pubkey: String,
        current_version: Version,
    ) -> Self {
        Self {
            db,
            github_api_base,
            minisign_pubkey,
            current_version,
            updates_dir: default_updates_dir(),
            state: Mutex::new(UpdateStatePayload::Idle { enabled: true }),
            pending_update: Mutex::new(None),
            downloaded_update: Mutex::new(None),
            cancel_flag: Arc::new(AtomicBool::new(false)),
        }
    }

    pub fn with_updates_dir(mut self, updates_dir: PathBuf) -> Self {
        self.updates_dir = updates_dir;
        self
    }

    pub fn get_config(&self) -> ReleaseUpdateConfig {
        match self.db.get_setting(CONFIG_SETTING_KEY) {
            Ok(Some(raw)) => serde_json::from_str::<ReleaseUpdateConfig>(&raw).unwrap_or_default(),
            _ => ReleaseUpdateConfig::default(),
        }
    }

    pub fn set_config(&self, mut config: ReleaseUpdateConfig) -> Result<ReleaseUpdateConfig, String> {
        config.repo_slug = validate_repo_slug(&config.repo_slug).map_err(|e| e.to_string())?;
        if is_default_repo(&config.repo_slug) {
            config.allow_custom_fork_sha256 = false;
        }
        let serialized = serde_json::to_string(&config).map_err(|e| e.to_string())?;
        self.db
            .set_setting(CONFIG_SETTING_KEY, &serialized)
            .map_err(|e| e.to_string())?;
        Ok(config)
    }

    pub fn get_state(&self) -> UpdateStatePayload {
        self.state.lock().unwrap().clone()
    }

    fn set_and_emit_state(&self, next: UpdateStatePayload, emitter: &dyn UpdateEventEmitter) {
        *self.state.lock().unwrap() = next.clone();
        emitter.emit_state(&next);
    }

    fn skipped_versions(&self) -> HashSet<String> {
        match self.db.get_setting(SKIPPED_VERSIONS_KEY) {
            Ok(Some(raw)) => serde_json::from_str(&raw).unwrap_or_default(),
            _ => HashSet::new(),
        }
    }

    pub fn skip_version(&self, version: &str, emitter: &dyn UpdateEventEmitter) -> Result<(), String> {
        let mut skipped = self.skipped_versions();
        skipped.insert(version.trim().trim_start_matches('v').to_string());
        let json = serde_json::to_string(&skipped).map_err(|e| e.to_string())?;
        self.db
            .set_setting(SKIPPED_VERSIONS_KEY, &json)
            .map_err(|e| e.to_string())?;
        *self.pending_update.lock().unwrap() = None;
        self.set_and_emit_state(UpdateStatePayload::Idle { enabled: true }, emitter);
        Ok(())
    }

    pub fn acknowledge_release_notes(&self, _version: &str) -> Result<(), String> {
        self.db
            .set_setting(PENDING_NOTES_KEY, "")
            .map_err(|e| e.to_string())
    }

    pub fn emit_pending_release_notes_if_any(&self, emitter: &dyn UpdateEventEmitter) {
        let Ok(Some(raw)) = self.db.get_setting(PENDING_NOTES_KEY) else {
            return;
        };
        let trimmed = raw.trim();
        if trimmed.is_empty() {
            return;
        }
        let Ok(payload) = serde_json::from_str::<PostUpdateReleaseNotesPayload>(trimmed) else {
            return;
        };
        let ver_str = payload.version.trim().trim_start_matches('v');
        let Ok(ver) = Version::parse(ver_str) else {
            return;
        };
        if ver <= self.current_version {
            emitter.emit_post_update_release_notes(&payload);
        }
    }

    pub async fn check(
        &self,
        http_client: &reqwest::Client,
        emitter: &dyn UpdateEventEmitter,
        silent: bool,
    ) -> Result<UpdateCheckResultPayload, String> {
        let config = self.get_config();
        let repo_slug = match validate_repo_slug(&config.repo_slug) {
            Ok(slug) => slug,
            Err(err) => {
                let msg = err.to_string();
                let res = UpdateCheckResultPayload::Error {
                    message: msg.clone(),
                };
                if !silent {
                    emitter.emit_check_result(&res);
                }
                return Err(msg);
            }
        };

        self.set_and_emit_state(UpdateStatePayload::Checking { enabled: true }, emitter);

        let url = format!(
            "{}/repos/{}/releases",
            self.github_api_base.trim_end_matches('/'),
            repo_slug
        );
        let response = http_client
            .get(&url)
            .header("Accept", "application/vnd.github+json")
            .header("User-Agent", "oorty-desktop-updater/3.5")
            .send()
            .await;

        let releases = match response {
            Ok(resp) if resp.status().is_success() => {
                match resp.json::<Vec<GitHubRelease>>().await {
                    Ok(list) => list,
                    Err(err) => {
                        let msg = format!("Invalid GitHub releases payload: {err}");
                        self.set_and_emit_state(UpdateStatePayload::Idle { enabled: true }, emitter);
                        if !silent {
                            emitter.emit_check_result(&UpdateCheckResultPayload::Error {
                                message: msg.clone(),
                            });
                        }
                        return Err(msg);
                    }
                }
            }
            Ok(resp) => {
                let msg = format!("GitHub releases request returned HTTP {}", resp.status());
                self.set_and_emit_state(UpdateStatePayload::Idle { enabled: true }, emitter);
                if !silent {
                    emitter.emit_check_result(&UpdateCheckResultPayload::Error {
                        message: msg.clone(),
                    });
                }
                return Err(msg);
            }
            Err(err) => {
                let msg = format!("Failed to reach update server: {err}");
                self.set_and_emit_state(UpdateStatePayload::Idle { enabled: true }, emitter);
                if !silent {
                    emitter.emit_check_result(&UpdateCheckResultPayload::Error {
                        message: msg.clone(),
                    });
                }
                return Err(msg);
            }
        };

        let resolved = match resolve_release_from_list(
            &releases,
            &config,
            &self.current_version,
            current_os(),
            current_arch(),
        ) {
            Ok(opt) => opt,
            Err(err) => {
                let msg = err.to_string();
                self.set_and_emit_state(UpdateStatePayload::Idle { enabled: true }, emitter);
                if !silent {
                    emitter.emit_check_result(&UpdateCheckResultPayload::Error {
                        message: msg.clone(),
                    });
                }
                return Err(msg);
            }
        };

        let Some(update) = resolved else {
            self.set_and_emit_state(UpdateStatePayload::Idle { enabled: true }, emitter);
            let res = UpdateCheckResultPayload::UpToDate {
                current_version: self.current_version.to_string(),
            };
            if !silent {
                emitter.emit_check_result(&res);
            }
            return Ok(res);
        };

        if self.skipped_versions().contains(&update.version) {
            self.set_and_emit_state(UpdateStatePayload::Idle { enabled: true }, emitter);
            let res = UpdateCheckResultPayload::UpToDate {
                current_version: self.current_version.to_string(),
            };
            if !silent {
                emitter.emit_check_result(&res);
            }
            return Ok(res);
        }

        let channel_str = update.channel.to_electron_channel().to_string();
        let state_payload = UpdateStatePayload::UpdateAvailable {
            enabled: true,
            version: update.version.clone(),
            channel: Some(channel_str.clone()),
            release_notes: update.release_notes.clone(),
        };
        let check_result = UpdateCheckResultPayload::Available {
            version: update.version.clone(),
            channel: Some(channel_str),
            release_notes: update.release_notes.clone(),
        };

        *self.pending_update.lock().unwrap() = Some(update);
        self.set_and_emit_state(state_payload, emitter);
        emitter.emit_check_result(&check_result);
        Ok(check_result)
    }

    pub async fn download(
        &self,
        http_client: &reqwest::Client,
        emitter: &dyn UpdateEventEmitter,
    ) -> Result<String, String> {
        let update = self.pending_update.lock().unwrap().clone();
        let update = match update {
            Some(u) => u,
            None => {
                // Check first if no pending update is cached yet.
                let check_res = self.check(http_client, emitter, false).await?;
                match check_res {
                    UpdateCheckResultPayload::Available { .. } => {}
                    UpdateCheckResultPayload::UpToDate { current_version } => {
                        return Ok(current_version);
                    }
                    _ => return Err("No update available to download".to_string()),
                }
                self.pending_update
                    .lock()
                    .unwrap()
                    .clone()
                    .ok_or_else(|| "No pending update after check".to_string())?
            }
        };

        self.cancel_flag.store(false, Ordering::SeqCst);
        let channel_str = update.channel.to_electron_channel().to_string();

        self.set_and_emit_state(
            UpdateStatePayload::DownloadProgress {
                enabled: true,
                progress: "0".to_string(),
                transferred_bytes: Some(0),
                total_bytes: None,
                version: Some(update.version.clone()),
                channel: Some(channel_str.clone()),
                release_notes: update.release_notes.clone(),
            },
            emitter,
        );

        let resp = http_client
            .get(&update.download_url)
            .header("User-Agent", "oorty-desktop-updater/3.5")
            .send()
            .await
            .map_err(|e| format!("Failed to download update: {e}"))?;
        if !resp.status().is_success() {
            self.set_and_emit_state(UpdateStatePayload::Idle { enabled: true }, emitter);
            return Err(format!("Update download returned HTTP {}", resp.status()));
        }

        let total_bytes = resp.content_length();
        let bytes = resp
            .bytes()
            .await
            .map_err(|e| format!("Failed to read update payload: {e}"))?;

        if self.cancel_flag.load(Ordering::SeqCst) {
            self.set_and_emit_state(UpdateStatePayload::Idle { enabled: true }, emitter);
            return Err("Update download cancelled".to_string());
        }

        let transferred = bytes.len() as u64;
        self.set_and_emit_state(
            UpdateStatePayload::DownloadProgress {
                enabled: true,
                progress: "100".to_string(),
                transferred_bytes: Some(transferred),
                total_bytes: Some(total_bytes.unwrap_or(transferred)),
                version: Some(update.version.clone()),
                channel: Some(channel_str.clone()),
                release_notes: update.release_notes.clone(),
            },
            emitter,
        );

        let config = self.get_config();
        let default_repo = is_default_repo(&config.repo_slug);
        if let Err(msg) = ensure_updater_key_allowed_for_repo(
            &config.repo_slug,
            &self.minisign_pubkey,
            allow_placeholder_updater_key_from_env(),
        ) {
            self.set_and_emit_state(UpdateStatePayload::Idle { enabled: true }, emitter);
            return Err(msg);
        }

        let file_sha256 = match &update.verification {
            VerificationPolicy::Minisign { signature_url } => {
                let sig_resp = http_client
                    .get(signature_url)
                    .header("User-Agent", "oorty-desktop-updater/3.5")
                    .send()
                    .await
                    .map_err(|e| format!("Failed to fetch Minisign signature: {e}"))?;
                if !sig_resp.status().is_success() {
                    return Err(format!(
                        "Failed to fetch Minisign signature: HTTP {}",
                        sig_resp.status()
                    ));
                }
                let sig_text = sig_resp
                    .text()
                    .await
                    .map_err(|e| format!("Failed to read Minisign signature: {e}"))?;
                verify_minisign_bytes(&bytes, &sig_text, &self.minisign_pubkey)
                    .map_err(|e| e.to_string())?;
                let mut hasher = Sha256::new();
                hasher.update(&bytes);
                hex::encode(hasher.finalize())
            }
            VerificationPolicy::Sha256 {
                expected_sha256,
                sha256_url,
            } => {
                if default_repo || !config.allow_custom_fork_sha256 {
                    return Err(UpdaterError::SignatureRequiredForDefaultRepo(
                        config.repo_slug,
                    )
                    .to_string());
                }
                let expected = if let Some(inline) = expected_sha256 {
                    inline.clone()
                } else if let Some(url) = sha256_url {
                    let sum_resp = http_client
                        .get(url)
                        .header("User-Agent", "oorty-desktop-updater/3.5")
                        .send()
                        .await
                        .map_err(|e| format!("Failed to fetch SHA-256 checksum: {e}"))?;
                    if !sum_resp.status().is_success() {
                        return Err(format!(
                            "Failed to fetch SHA-256 checksum: HTTP {}",
                            sum_resp.status()
                        ));
                    }
                    let text = sum_resp
                        .text()
                        .await
                        .map_err(|e| format!("Failed to read SHA-256 checksum: {e}"))?;
                    parse_sha256_text(&text, &update.asset_name)
                        .ok_or_else(|| format!("No SHA-256 entry for {}", update.asset_name))?
                } else {
                    return Err(UpdaterError::MissingVerification(update.asset_name).to_string());
                };
                verify_sha256_bytes(&bytes, &expected).map_err(|e| e.to_string())?
            }
        };

        let updates_dir = self.updates_dir.clone();
        fs::create_dir_all(&updates_dir).map_err(|e| e.to_string())?;
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            fs::set_permissions(&updates_dir, fs::Permissions::from_mode(0o700))
                .map_err(|e| e.to_string())?;
        }
        let sanitized_name = PathBuf::from(&update.asset_name)
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or("oorty-update.bin")
            .to_string();
        let file_path = updates_dir.join(format!("{}-{}", update.version, sanitized_name));
        fs::write(&file_path, &bytes).map_err(|e| e.to_string())?;
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let _ = fs::set_permissions(&file_path, fs::Permissions::from_mode(0o600));
        }

        *self.downloaded_update.lock().unwrap() = Some(DownloadedUpdate {
            version: update.version.clone(),
            channel: update.channel,
            file_path,
            file_sha256,
            release_notes: update.release_notes.clone(),
        });

        self.set_and_emit_state(
            UpdateStatePayload::UpdateDownloaded {
                enabled: true,
                version: update.version.clone(),
                channel: Some(channel_str),
                release_notes: update.release_notes,
            },
            emitter,
        );
        emitter.emit_ready(&update.version);

        Ok(update.version)
    }

    pub fn cancel_download(&self, emitter: &dyn UpdateEventEmitter) {
        self.cancel_flag.store(true, Ordering::SeqCst);
        self.set_and_emit_state(UpdateStatePayload::Idle { enabled: true }, emitter);
    }

    pub fn install(
        &self,
        app: Option<&AppHandle>,
        emitter: &dyn UpdateEventEmitter,
    ) -> Result<(), String> {
        let downloaded = self
            .downloaded_update
            .lock()
            .unwrap()
            .clone()
            .ok_or_else(|| "No downloaded update ready to install".to_string())?;

        let bytes = fs::read(&downloaded.file_path)
            .map_err(|e| format!("Downloaded installer missing: {e}"))?;
        verify_sha256_bytes(&bytes, &downloaded.file_sha256).map_err(|e| e.to_string())?;

        if let Some(notes) = &downloaded.release_notes {
            if let Ok(json) = serde_json::to_string(notes) {
                let _ = self.db.set_setting(PENDING_NOTES_KEY, &json);
            }
        }

        #[cfg(target_os = "windows")]
        {
            std::process::Command::new(&downloaded.file_path)
                .spawn()
                .map_err(|e| format!("Failed to launch installer: {e}"))?;
        }
        #[cfg(target_os = "macos")]
        {
            std::process::Command::new("open")
                .arg(&downloaded.file_path)
                .spawn()
                .map_err(|e| format!("Failed to open installer: {e}"))?;
        }
        #[cfg(target_os = "linux")]
        {
            let lower = downloaded.file_path.to_string_lossy().to_ascii_lowercase();
            if lower.ends_with(".appimage") {
                use std::os::unix::fs::PermissionsExt;
                let _ = fs::set_permissions(
                    &downloaded.file_path,
                    fs::Permissions::from_mode(0o755),
                );
            }
            let _ = std::process::Command::new("xdg-open")
                .arg(&downloaded.file_path)
                .spawn();
        }

        self.set_and_emit_state(UpdateStatePayload::Idle { enabled: true }, emitter);
        if let Some(app_handle) = app {
            app_handle.restart();
        }

        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    // Throwaway Minisign test vector from minisign-verify / tauri-plugin-updater.
    const TEST_PUBLIC_KEY: &str = "untrusted comment: minisign public key: A49EF4746FA6E6D7\nRWTX5qZvdPSepDGWg2bz8n6ArQnBMwgQK1geVosorcbLzcunD+KJ+cYe";
    const TEST_SIGNATURE: &str = "untrusted comment: signature from tauri secret key\nRUTX5qZvdPSepPF2zsjvP/L/TQtBLRnWRvaq+4omK1UEugtQp/USrGiI1v762sDy3id3aor7bRC9ETyeot6lMHHrWoZ5hjUM1Qc=\ntrusted comment: timestamp:1791649051\tfile:payload\tversion:2.0.0\nDDq2CLOEl5cQmC2eJRHlnZPVViOZsu1CjpPKQoei4A/XBfkDqGO0B+QMrcrHgEQ5qV3mne75tdFWhJpqUXh9AA==";

    fn sample_asset_name(os: &str, arch: &str) -> String {
        match os {
            "windows" => format!("Oorty_4.0.0_{arch}-setup.exe"),
            "macos" => format!("Oorty_4.0.0_{arch}.app.tar.gz"),
            _ => format!("Oorty_4.0.0_{arch}.AppImage"),
        }
    }

    fn make_release(
        tag: &str,
        prerelease: bool,
        with_sig: bool,
        sha256: Option<String>,
        os: &str,
        arch: &str,
    ) -> GitHubRelease {
        let asset_name = sample_asset_name(os, arch);
        let mut assets = vec![GitHubReleaseAsset {
            name: asset_name.clone(),
            browser_download_url: format!("https://example.invalid/{tag}/{asset_name}"),
            size: 1024,
            digest: sha256.map(|h| format!("sha256:{h}")),
        }];
        if with_sig {
            assets.push(GitHubReleaseAsset {
                name: format!("{asset_name}.sig"),
                browser_download_url: format!("https://example.invalid/{tag}/{asset_name}.sig"),
                size: 256,
                digest: None,
            });
        }
        GitHubRelease {
            tag_name: tag.to_string(),
            name: Some(format!("Oorty {tag}")),
            prerelease,
            draft: false,
            body: Some(format!("Notes for {tag}")),
            published_at: Some("2026-01-01T00:00:00Z".to_string()),
            assets,
        }
    }

    #[test]
    fn filters_stable_vs_prerelease_channels() {
        let os = current_os();
        let arch = current_arch();
        let current = Version::new(3, 16, 0);
        let releases = vec![
            make_release("v3.18.0-rc.1", true, true, None, os, arch),
            make_release("v3.17.0", false, true, None, os, arch),
            make_release("v3.15.0", false, true, None, os, arch),
        ];

        let stable_cfg = ReleaseUpdateConfig {
            channel: ReleaseUpdateChannel::Stable,
            ..Default::default()
        };
        let stable_pick = resolve_release_from_list(&releases, &stable_cfg, &current, os, arch)
            .expect("stable check")
            .expect("should pick 3.17.0");
        assert_eq!(stable_pick.version, "3.17.0");
        assert!(!stable_pick.prerelease);

        let pre_cfg = ReleaseUpdateConfig {
            channel: ReleaseUpdateChannel::Prerelease,
            ..Default::default()
        };
        let pre_pick = resolve_release_from_list(&releases, &pre_cfg, &current, os, arch)
            .expect("prerelease check")
            .expect("should pick 3.18.0-rc.1");
        assert_eq!(pre_pick.version, "3.18.0-rc.1");
        assert!(pre_pick.prerelease);
    }

    #[test]
    fn enforces_minisign_on_default_repo_even_when_fork_sha256_flag_set() {
        let os = current_os();
        let arch = current_arch();
        let current = Version::new(3, 16, 0);
        let sha = "a".repeat(64);

        // Default repo release WITHOUT .sig, only sha256 digest
        let unsigned_releases = vec![make_release("v3.17.0", false, false, Some(sha.clone()), os, arch)];
        let default_cfg_with_flag = ReleaseUpdateConfig {
            repo_slug: "Sednium-Technologies/OORTY".to_string(),
            channel: ReleaseUpdateChannel::Stable,
            auto_check: true,
            allow_custom_fork_sha256: true,
        };
        let err = resolve_release_from_list(&unsigned_releases, &default_cfg_with_flag, &current, os, arch)
            .unwrap_err();
        assert!(matches!(err, UpdaterError::SignatureRequiredForDefaultRepo(_)));

        // Custom fork WITHOUT allowCustomForkSha256 and WITHOUT .sig -> rejected
        let fork_strict_cfg = ReleaseUpdateConfig {
            repo_slug: "someone/oorty-fork".to_string(),
            channel: ReleaseUpdateChannel::Stable,
            auto_check: true,
            allow_custom_fork_sha256: false,
        };
        let fork_err = resolve_release_from_list(&unsigned_releases, &fork_strict_cfg, &current, os, arch)
            .unwrap_err();
        assert!(matches!(fork_err, UpdaterError::SignatureRequired(_)));

        // Custom fork WITH allowCustomForkSha256 = true and sha256 -> allowed with Sha256 policy
        let fork_sha_cfg = ReleaseUpdateConfig {
            repo_slug: "someone/oorty-fork".to_string(),
            channel: ReleaseUpdateChannel::Stable,
            auto_check: true,
            allow_custom_fork_sha256: true,
        };
        let resolved = resolve_release_from_list(&unsigned_releases, &fork_sha_cfg, &current, os, arch)
            .expect("custom fork sha256 should resolve")
            .expect("should find update");
        assert!(matches!(
            resolved.verification,
            VerificationPolicy::Sha256 { .. }
        ));
    }

    #[test]
    fn verifies_minisign_and_sha256_rejects_tampered_bytes() {
        let b64_pub = base64::engine::general_purpose::STANDARD.encode(TEST_PUBLIC_KEY);
        let b64_sig = base64::engine::general_purpose::STANDARD.encode(TEST_SIGNATURE);

        verify_minisign_bytes(b"test", &b64_sig, &b64_pub).expect("valid minisign passes");
        verify_minisign_bytes(b"test", TEST_SIGNATURE, TEST_PUBLIC_KEY)
            .expect("raw minisign passes");
        assert!(matches!(
            verify_minisign_bytes(b"tampered", &b64_sig, &b64_pub),
            Err(UpdaterError::SignatureInvalid(_))
        ));

        let mut hasher = Sha256::new();
        hasher.update(b"fork-binary");
        let good_sha = hex::encode(hasher.finalize());
        verify_sha256_bytes(b"fork-binary", &good_sha).expect("matching sha256 passes");
        assert!(matches!(
            verify_sha256_bytes(b"tampered", &good_sha),
            Err(UpdaterError::ChecksumMismatch { .. })
        ));
    }

    struct RecordingEmitter {
        states: Mutex<Vec<UpdateStatePayload>>,
        results: Mutex<Vec<UpdateCheckResultPayload>>,
        ready: Mutex<Vec<String>>,
        notes: Mutex<Vec<PostUpdateReleaseNotesPayload>>,
    }

    impl RecordingEmitter {
        fn new() -> Self {
            Self {
                states: Mutex::new(Vec::new()),
                results: Mutex::new(Vec::new()),
                ready: Mutex::new(Vec::new()),
                notes: Mutex::new(Vec::new()),
            }
        }
    }

    impl UpdateEventEmitter for RecordingEmitter {
        fn emit_state(&self, payload: &UpdateStatePayload) {
            self.states.lock().unwrap().push(payload.clone());
        }

        fn emit_check_result(&self, payload: &UpdateCheckResultPayload) {
            self.results.lock().unwrap().push(payload.clone());
        }

        fn emit_ready(&self, version: &str) {
            self.ready.lock().unwrap().push(version.to_string());
        }

        fn emit_post_update_release_notes(&self, payload: &PostUpdateReleaseNotesPayload) {
            self.notes.lock().unwrap().push(payload.clone());
        }
    }

    #[tokio::test]
    async fn mock_github_check_and_download_emits_events_and_enforces_minisign() {
        use tokio::io::{AsyncReadExt, AsyncWriteExt};
        use tokio::net::TcpListener;

        const UNVERSIONED_PUBKEY: &str = "untrusted comment: minisign public key E7620F1842B4E81F\nRWQf6LRCGA9i53mlYecO4IzT51TGPpvWucNSCh1CBM0QTaLn73Y7GFO3";
        const UNVERSIONED_SIG: &str = "untrusted comment: signature from minisign secret key\nRUQf6LRCGA9i559r3g7V1qNyJDApGip8MfqcadIgT9CuhV3EMhHoN1mGTkUidF/z7SrlQgXdy8ofjb7bNJJylDOocrCo8KLzZwo=\ntrusted comment: timestamp:1633700835\tfile:test\tprehashed\nwLMDjy9FLAuxZ3q4NlEvkgtyhrr0gtTu6KC4KBJdITbbOeAi1zBIYo0v4iTgt8jJpIidRJnp94ABQkJAgAooBQ==";

        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        let base_url = format!("http://{addr}");
        let os = current_os();
        let arch = current_arch();
        let asset_name = sample_asset_name(os, arch);

        let releases_json = serde_json::to_string(&vec![GitHubRelease {
            tag_name: "v9.9.9".to_string(),
            name: Some("Oorty v9.9.9".to_string()),
            prerelease: false,
            draft: false,
            body: Some("Release notes".to_string()),
            published_at: Some("2026-02-01T00:00:00Z".to_string()),
            assets: vec![
                GitHubReleaseAsset {
                    name: asset_name.clone(),
                    browser_download_url: format!("{base_url}/download/installer"),
                    size: 4,
                    digest: None,
                },
                GitHubReleaseAsset {
                    name: format!("{asset_name}.sig"),
                    browser_download_url: format!("{base_url}/download/installer.sig"),
                    size: UNVERSIONED_SIG.len() as u64,
                    digest: None,
                },
            ],
        }])
        .unwrap();

        let server = tokio::spawn(async move {
            for _ in 0..3 {
                let (mut stream, _) = listener.accept().await.unwrap();
                let mut buf = [0u8; 2048];
                let n = stream.read(&mut buf).await.unwrap();
                let req = String::from_utf8_lossy(&buf[..n]);
                let (content_type, body) = if req.contains("/releases") {
                    ("application/json", releases_json.clone())
                } else if req.contains("/download/installer.sig") {
                    ("text/plain", UNVERSIONED_SIG.to_string())
                } else {
                    ("application/octet-stream", "test".to_string())
                };
                let resp = format!(
                    "HTTP/1.1 200 OK\r\nContent-Type: {content_type}\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
                    body.len()
                );
                let _ = stream.write_all(resp.as_bytes()).await;
            }
        });

        let updates_dir = std::env::temp_dir().join(format!("oorty-updater-test-{}", uuid::Uuid::new_v4()));
        let db = Arc::new(DatabaseService::new_in_memory().unwrap());
        let manager = UpdaterManager::with_options(
            db,
            base_url,
            UNVERSIONED_PUBKEY.to_string(),
            Version::new(3, 16, 0),
        )
        .with_updates_dir(updates_dir.clone());
        let http = reqwest::Client::new();
        let emitter = RecordingEmitter::new();

        let check_res = manager.check(&http, &emitter, false).await.unwrap();
        assert!(matches!(
            check_res,
            UpdateCheckResultPayload::Available { ref version, .. } if version == "9.9.9"
        ));

        let downloaded_ver = manager.download(&http, &emitter).await.unwrap();
        assert_eq!(downloaded_ver, "9.9.9");
        assert_eq!(emitter.ready.lock().unwrap().as_slice(), ["9.9.9"]);
        assert!(emitter
            .states
            .lock()
            .unwrap()
            .iter()
            .any(|s| matches!(s, UpdateStatePayload::UpdateDownloaded { version, .. } if version == "9.9.9")));

        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let mode = fs::metadata(&updates_dir).unwrap().permissions().mode() & 0o777;
            assert_eq!(mode, 0o700);
        }

        let _ = fs::remove_dir_all(&updates_dir);
        server.abort();
    }

    #[test]
    fn resolves_updater_pubkey_hierarchy_and_rejects_placeholder_for_default_repo() {
        let conf_with_custom = r#"{"plugins":{"updater":{"pubkey":"CUSTOM_CONF_KEY"}}}"#;
        assert_eq!(
            resolve_updater_pubkey_with_sources(
                Some("RUNTIME_KEY".to_string()),
                Some("COMPILE_KEY"),
                conf_with_custom,
            ),
            "RUNTIME_KEY"
        );
        assert_eq!(
            resolve_updater_pubkey_with_sources(None, Some("COMPILE_KEY"), conf_with_custom),
            "COMPILE_KEY"
        );
        assert_eq!(
            resolve_updater_pubkey_with_sources(None, None, conf_with_custom),
            "CUSTOM_CONF_KEY"
        );
        assert_eq!(
            resolve_updater_pubkey_with_sources(None, None, "{}"),
            PLACEHOLDER_MINISIGN_PUBKEY
        );

        assert!(is_placeholder_updater_key(PLACEHOLDER_MINISIGN_PUBKEY));
        assert!(!is_placeholder_updater_key(TEST_PUBLIC_KEY));

        // Non-test default repo rejects placeholder key unless override is enabled
        let err = ensure_updater_key_allowed_for_repo(
            "Sednium-Technologies/OORTY",
            PLACEHOLDER_MINISIGN_PUBKEY,
            false,
        )
        .unwrap_err();
        assert!(err.contains("placeholder Minisign public key"));

        ensure_updater_key_allowed_for_repo(
            "Sednium-Technologies/OORTY",
            PLACEHOLDER_MINISIGN_PUBKEY,
            true,
        )
        .expect("explicit override allows placeholder key");
        ensure_updater_key_allowed_for_repo(
            "Sednium-Technologies/OORTY",
            TEST_PUBLIC_KEY,
            false,
        )
        .expect("non-placeholder key passes for default repo");
        ensure_updater_key_allowed_for_repo(
            "someone/oorty-fork",
            PLACEHOLDER_MINISIGN_PUBKEY,
            false,
        )
        .expect("fork repo is not blocked by default-repo placeholder check");
    }

    #[tokio::test]
    async fn silent_check_suppresses_up_to_date_and_error_toasts_but_emits_available() {
        use tokio::io::{AsyncReadExt, AsyncWriteExt};
        use tokio::net::TcpListener;

        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        let base_url = format!("http://{addr}");

        let server = tokio::spawn(async move {
            for i in 0..2 {
                let (mut stream, _) = listener.accept().await.unwrap();
                let mut buf = [0u8; 1024];
                let _ = stream.read(&mut buf).await.unwrap();
                let (status, body) = if i == 0 {
                    ("200 OK", "[]".to_string())
                } else {
                    ("500 Internal Server Error", "err".to_string())
                };
                let resp = format!(
                    "HTTP/1.1 {status}\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
                    body.len()
                );
                let _ = stream.write_all(resp.as_bytes()).await;
            }
        });

        let db = Arc::new(DatabaseService::new_in_memory().unwrap());
        let manager = UpdaterManager::with_options(
            db,
            base_url,
            TEST_PUBLIC_KEY.to_string(),
            Version::new(3, 16, 0),
        );
        let http = reqwest::Client::new();
        let emitter = RecordingEmitter::new();

        // 1. UpToDate in silent mode -> returns Ok(UpToDate) without emitting check result toast
        let res = manager.check(&http, &emitter, true).await.unwrap();
        assert!(matches!(res, UpdateCheckResultPayload::UpToDate { .. }));
        assert!(emitter.results.lock().unwrap().is_empty());

        // 2. Error in silent mode -> returns Err without emitting check result toast
        let err = manager.check(&http, &emitter, true).await.unwrap_err();
        assert!(err.contains("500"));
        assert!(emitter.results.lock().unwrap().is_empty());

        server.abort();
    }

    #[test]
    fn emit_pending_release_notes_guards_future_versions() {
        let db = Arc::new(DatabaseService::new_in_memory().unwrap());
        let manager = UpdaterManager::with_options(
            Arc::clone(&db),
            DEFAULT_GITHUB_API_BASE.to_string(),
            TEST_PUBLIC_KEY.to_string(),
            Version::new(3, 16, 0),
        );
        let emitter = RecordingEmitter::new();

        let future_notes = PostUpdateReleaseNotesPayload {
            version: "3.17.0".to_string(),
            title: "Oorty v3.17.0".to_string(),
            markdown: "Future".to_string(),
            release_date: None,
        };
        db.set_setting(PENDING_NOTES_KEY, &serde_json::to_string(&future_notes).unwrap())
            .unwrap();
        manager.emit_pending_release_notes_if_any(&emitter);
        assert!(emitter.notes.lock().unwrap().is_empty());

        let current_notes = PostUpdateReleaseNotesPayload {
            version: "v3.16.0".to_string(),
            title: "Oorty v3.16.0".to_string(),
            markdown: "Current".to_string(),
            release_date: None,
        };
        db.set_setting(PENDING_NOTES_KEY, &serde_json::to_string(&current_notes).unwrap())
            .unwrap();
        manager.emit_pending_release_notes_if_any(&emitter);
        assert_eq!(emitter.notes.lock().unwrap().len(), 1);
        assert_eq!(emitter.notes.lock().unwrap()[0].version, "v3.16.0");
    }
}
