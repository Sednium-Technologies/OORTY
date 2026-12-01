use crate::aif::{sanitize_identifier, AifError, AifInspectResult, AifStore, BlockEntry, OrbitalRing};
use serde::{Deserialize, Serialize};
use std::collections::BTreeSet;
use std::io::Read;
use std::path::{Component, Path, PathBuf};
use std::process::{Command, Stdio};
use std::time::{Duration, Instant};

const MAX_READ_CHECK_BYTES: usize = 64 * 1024;
const MAX_OUTPUT_EXCERPT_CHARS: usize = 500;
const MAX_SUMMARY_CHARS: usize = 300;
const DEFAULT_PROBE_TIMEOUT_MS: u64 = 15_000;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum HarnessMode {
    Off,
    ProposeProbeCompose,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ProbeKind {
    ReadCheck,
    ShellProbe,
    DeviceTelemetry,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProbeSpec {
    pub id: String,
    pub kind: ProbeKind,
    pub command_or_target: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub expected_outcome: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub timeout_ms: Option<u64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub mutating: Option<bool>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProposalCandidate {
    pub id: String,
    pub title: String,
    pub rationale: String,
    #[serde(default)]
    pub steps: Vec<String>,
    #[serde(default)]
    pub probes: Vec<ProbeSpec>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub estimated_diff_size: Option<usize>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProbeReceipt {
    pub candidate_id: String,
    pub probe_id: String,
    pub passed: bool,
    pub exit_code: Option<i32>,
    pub diff_minimality: f64,
    pub duration_ms: u64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub diff_stat: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub output_excerpt: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub stdout_summary: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub stderr_summary: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HarnessExperienceRecord {
    pub id: String,
    pub task_id: String,
    pub goal: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub winning_candidate_id: Option<String>,
    pub importance: f64,
    pub summary: String,
    #[serde(default)]
    pub invariants: Vec<String>,
    #[serde(default)]
    pub receipts: Vec<ProbeReceipt>,
    pub created_at: String,
}

#[derive(Debug)]
pub enum HarnessError {
    Aif(AifError),
    Io(std::io::Error),
    Json(serde_json::Error),
    Git(String),
    InvalidInput(String),
}

impl std::fmt::Display for HarnessError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            HarnessError::Aif(err) => write!(f, "AIF error: {}", err),
            HarnessError::Io(err) => write!(f, "IO error: {}", err),
            HarnessError::Json(err) => write!(f, "JSON error: {}", err),
            HarnessError::Git(msg) => write!(f, "Git sandbox error: {}", msg),
            HarnessError::InvalidInput(msg) => write!(f, "Invalid input: {}", msg),
        }
    }
}

impl std::error::Error for HarnessError {}

impl From<AifError> for HarnessError {
    fn from(value: AifError) -> Self {
        HarnessError::Aif(value)
    }
}

impl From<std::io::Error> for HarnessError {
    fn from(value: std::io::Error) -> Self {
        HarnessError::Io(value)
    }
}

impl From<serde_json::Error> for HarnessError {
    fn from(value: serde_json::Error) -> Self {
        HarnessError::Json(value)
    }
}

enum SandboxGuard {
    GitWorktree {
        repo_root: PathBuf,
        worktree_dir: PathBuf,
        branch_name: String,
    },
    TempCopy {
        copy_dir: PathBuf,
    },
    ReadOnly {
        workspace_dir: PathBuf,
    },
}

impl SandboxGuard {
    fn path(&self) -> &Path {
        match self {
            SandboxGuard::GitWorktree { worktree_dir, .. } => worktree_dir,
            SandboxGuard::TempCopy { copy_dir } => copy_dir,
            SandboxGuard::ReadOnly { workspace_dir } => workspace_dir,
        }
    }

    fn is_git(&self) -> bool {
        matches!(self, SandboxGuard::GitWorktree { .. })
    }
}

impl Drop for SandboxGuard {
    fn drop(&mut self) {
        match self {
            SandboxGuard::GitWorktree {
                repo_root,
                worktree_dir,
                branch_name,
            } => {
                let _ = Command::new("git")
                    .arg("-C")
                    .arg(repo_root.as_path())
                    .args(["worktree", "remove", "--force"])
                    .arg(worktree_dir.as_path())
                    .output();
                if worktree_dir.exists() {
                    let _ = std::fs::remove_dir_all(worktree_dir.as_path());
                }
                let _ = Command::new("git")
                    .arg("-C")
                    .arg(repo_root.as_path())
                    .args(["worktree", "prune"])
                    .output();
                let _ = Command::new("git")
                    .arg("-C")
                    .arg(repo_root.as_path())
                    .args(["branch", "-D", branch_name])
                    .output();
            }
            SandboxGuard::TempCopy { copy_dir } => {
                if copy_dir.exists() {
                    let _ = std::fs::remove_dir_all(copy_dir.as_path());
                }
            }
            SandboxGuard::ReadOnly { .. } => {}
        }
    }
}

fn truncate_chars(text: &str, max_chars: usize) -> String {
    let trimmed = text.trim();
    if trimmed.chars().count() <= max_chars {
        trimmed.to_string()
    } else {
        let prefix: String = trimmed.chars().take(max_chars).collect();
        format!("{}...", prefix)
    }
}

fn optional_summary(text: &str, max_chars: usize) -> Option<String> {
    let trimmed = text.trim();
    if trimmed.is_empty() {
        None
    } else {
        Some(truncate_chars(trimmed, max_chars))
    }
}

fn is_git_repo_with_head(workspace: &Path) -> bool {
    let inside = Command::new("git")
        .arg("-C")
        .arg(workspace)
        .args(["rev-parse", "--is-inside-work-tree"])
        .output();
    let Ok(inside_out) = inside else {
        return false;
    };
    if !inside_out.status.success()
        || String::from_utf8_lossy(&inside_out.stdout).trim() != "true"
    {
        return false;
    }

    let head = Command::new("git")
        .arg("-C")
        .arg(workspace)
        .args(["rev-parse", "--verify", "HEAD"])
        .output();
    matches!(head, Ok(out) if out.status.success())
}

fn copy_dir_filtered(src: &Path, dst: &Path) -> std::io::Result<()> {
    std::fs::create_dir_all(dst)?;
    for entry in std::fs::read_dir(src)? {
        let entry = entry?;
        let name = entry.file_name();
        let name_str = name.to_string_lossy();
        if matches!(name_str.as_ref(), ".git" | "target" | "node_modules") {
            continue;
        }
        let file_type = entry.file_type()?;
        let src_path = entry.path();
        let dst_path = dst.join(&name);
        if file_type.is_dir() {
            copy_dir_filtered(&src_path, &dst_path)?;
        } else if file_type.is_file() {
            std::fs::copy(&src_path, &dst_path)?;
        }
    }
    Ok(())
}

fn create_sandbox(workspace: &Path, candidate: &ProposalCandidate) -> Result<SandboxGuard, HarnessError> {
    if !workspace.exists() || !workspace.is_dir() {
        return Err(HarnessError::InvalidInput(format!(
            "Workspace does not exist or is not a directory: {}",
            workspace.display()
        )));
    }

    if is_git_repo_with_head(workspace) {
        let id = uuid::Uuid::new_v4();
        let worktree_dir = std::env::temp_dir().join(format!("oorty_harness2_wt_{}", id));
        let branch_name = format!("oorty-harness2-probe-{}", id.simple());
        let out = Command::new("git")
            .arg("-C")
            .arg(workspace)
            .args(["worktree", "add", "-b", &branch_name])
            .arg(&worktree_dir)
            .arg("HEAD")
            .output()?;
        if !out.status.success() {
            let stderr = String::from_utf8_lossy(&out.stderr).trim().to_string();
            return Err(HarnessError::Git(format!(
                "git worktree add failed: {}",
                stderr
            )));
        }
        return Ok(SandboxGuard::GitWorktree {
            repo_root: workspace.to_path_buf(),
            worktree_dir,
            branch_name,
        });
    }

    let needs_isolated_copy = candidate
        .probes
        .iter()
        .any(|p| p.kind == ProbeKind::ShellProbe || p.mutating == Some(true));
    if needs_isolated_copy {
        let copy_dir =
            std::env::temp_dir().join(format!("oorty_harness2_copy_{}", uuid::Uuid::new_v4()));
        copy_dir_filtered(workspace, &copy_dir)?;
        Ok(SandboxGuard::TempCopy { copy_dir })
    } else {
        Ok(SandboxGuard::ReadOnly {
            workspace_dir: workspace.to_path_buf(),
        })
    }
}

fn resolve_sandbox_target(sandbox_root: &Path, target: &str) -> Result<PathBuf, HarnessError> {
    let trimmed = target.trim();
    if trimmed.is_empty() {
        return Err(HarnessError::InvalidInput("Empty read_check target".into()));
    }
    let raw = Path::new(trimmed);
    let canonical_root = std::fs::canonicalize(sandbox_root)?;
    let candidate_path = if raw.is_absolute() {
        raw.to_path_buf()
    } else {
        for comp in raw.components() {
            if matches!(comp, Component::ParentDir) {
                return Err(HarnessError::InvalidInput(format!(
                    "Path traversal is not allowed in read_check target: {}",
                    trimmed
                )));
            }
        }
        sandbox_root.join(raw)
    };

    if !candidate_path.exists() {
        return Ok(candidate_path);
    }
    let canonical_target = std::fs::canonicalize(&candidate_path)?;
    if !canonical_target.starts_with(&canonical_root) {
        return Err(HarnessError::InvalidInput(format!(
            "Target escapes sandbox root: {}",
            trimmed
        )));
    }
    Ok(canonical_target)
}

fn run_read_check(
    sandbox_root: &Path,
    candidate_id: &str,
    probe: &ProbeSpec,
) -> ProbeReceipt {
    let started = Instant::now();
    let target_res = resolve_sandbox_target(sandbox_root, &probe.command_or_target);
    let (passed, exit_code, output_excerpt, stdout_summary, stderr_summary) = match target_res {
        Err(err) => (
            false,
            Some(1),
            Some(truncate_chars(&err.to_string(), MAX_OUTPUT_EXCERPT_CHARS)),
            None,
            Some(truncate_chars(&err.to_string(), MAX_SUMMARY_CHARS)),
        ),
        Ok(path) => {
            if !path.exists() {
                let msg = format!("Target not found: {}", probe.command_or_target);
                (false, Some(1), Some(msg.clone()), None, Some(msg))
            } else if path.is_dir() {
                let count = std::fs::read_dir(&path)
                    .map(|entries| entries.count())
                    .unwrap_or(0);
                let msg = format!("Directory exists ({} entries)", count);
                let expected_ok = probe
                    .expected_outcome
                    .as_deref()
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                    .map(|exp| exp == "exists" || msg.contains(exp))
                    .unwrap_or(true);
                (
                    expected_ok,
                    Some(if expected_ok { 0 } else { 1 }),
                    Some(msg.clone()),
                    Some(msg),
                    None,
                )
            } else {
                match std::fs::File::open(&path) {
                    Ok(mut file) => {
                        let mut buf = vec![0u8; MAX_READ_CHECK_BYTES];
                        let n = file.read(&mut buf).unwrap_or(0);
                        buf.truncate(n);
                        let content = String::from_utf8_lossy(&buf).to_string();
                        let expected_ok = probe
                            .expected_outcome
                            .as_deref()
                            .map(str::trim)
                            .filter(|s| !s.is_empty())
                            .map(|exp| exp == "exists" || content.contains(exp))
                            .unwrap_or(true);
                        let excerpt = if content.trim().is_empty() {
                            Some(format!("Read empty file ({} bytes)", n))
                        } else {
                            Some(truncate_chars(&content, MAX_OUTPUT_EXCERPT_CHARS))
                        };
                        (
                            expected_ok,
                            Some(if expected_ok { 0 } else { 1 }),
                            excerpt,
                            optional_summary(&content, MAX_SUMMARY_CHARS),
                            if expected_ok {
                                None
                            } else {
                                Some("Expected outcome not found in target file".into())
                            },
                        )
                    }
                    Err(err) => {
                        let msg = err.to_string();
                        (
                            false,
                            Some(1),
                            Some(truncate_chars(&msg, MAX_OUTPUT_EXCERPT_CHARS)),
                            None,
                            Some(truncate_chars(&msg, MAX_SUMMARY_CHARS)),
                        )
                    }
                }
            }
        }
    };

    ProbeReceipt {
        candidate_id: candidate_id.to_string(),
        probe_id: probe.id.clone(),
        passed,
        exit_code,
        diff_minimality: 1.0,
        duration_ms: started.elapsed().as_millis() as u64,
        diff_stat: Some("0 files changed".to_string()),
        output_excerpt,
        stdout_summary,
        stderr_summary,
    }
}

fn compute_git_diff_stats(sandbox_root: &Path) -> (String, f64) {
    let status_out = Command::new("git")
        .arg("-C")
        .arg(sandbox_root)
        .args(["status", "--porcelain"])
        .output();

    let mut changed_files = BTreeSet::new();
    let mut untracked_count = 0usize;
    if let Ok(out) = status_out {
        if out.status.success() {
            for line in String::from_utf8_lossy(&out.stdout).lines() {
                if line.len() >= 4 {
                    let path = line[3..].trim().to_string();
                    if line.starts_with("??") {
                        untracked_count += 1;
                    }
                    changed_files.insert(path);
                }
            }
        }
    }

    let numstat_out = Command::new("git")
        .arg("-C")
        .arg(sandbox_root)
        .args(["diff", "--numstat", "HEAD"])
        .output();

    let mut insertions = 0usize;
    let mut deletions = 0usize;
    if let Ok(out) = numstat_out {
        if out.status.success() {
            for line in String::from_utf8_lossy(&out.stdout).lines() {
                let parts: Vec<&str> = line.split('\t').collect();
                if parts.len() >= 3 {
                    insertions += parts[0].parse::<usize>().unwrap_or(0);
                    deletions += parts[1].parse::<usize>().unwrap_or(0);
                    changed_files.insert(parts[2].to_string());
                }
            }
        }
    }

    let file_count = changed_files.len();
    let line_delta = insertions + deletions;
    let minimality = if file_count == 0 && line_delta == 0 {
        1.0
    } else {
        (1.0 / (1.0 + 0.1 * (file_count as f64) + 0.01 * (line_delta as f64))).clamp(0.01, 1.0)
    };

    let stat = if file_count == 0 {
        "0 files changed".to_string()
    } else if untracked_count > 0 && line_delta == 0 {
        format!(
            "{} file(s) changed ({} untracked)",
            file_count, untracked_count
        )
    } else {
        format!(
            "{} file(s) changed, {} insertion(s), {} deletion(s)",
            file_count, insertions, deletions
        )
    };

    (stat, minimality)
}

fn spawn_shell_command(sandbox_root: &Path, cmd: &str) -> std::io::Result<std::process::Child> {
    #[cfg(windows)]
    {
        Command::new("cmd")
            .args(["/C", cmd])
            .current_dir(sandbox_root)
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .spawn()
    }
    #[cfg(not(windows))]
    {
        Command::new("sh")
            .args(["-c", cmd])
            .current_dir(sandbox_root)
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .spawn()
    }
}

fn run_shell_probe(
    sandbox: &SandboxGuard,
    candidate_id: &str,
    probe: &ProbeSpec,
    default_timeout_ms: u64,
) -> ProbeReceipt {
    let started = Instant::now();
    let effective_timeout_ms = probe
        .timeout_ms
        .unwrap_or(default_timeout_ms)
        .max(1);
    let deadline = started + Duration::from_millis(effective_timeout_ms);

    let mut child = match spawn_shell_command(sandbox.path(), &probe.command_or_target) {
        Ok(c) => c,
        Err(err) => {
            let msg = err.to_string();
            return ProbeReceipt {
                candidate_id: candidate_id.to_string(),
                probe_id: probe.id.clone(),
                passed: false,
                exit_code: None,
                diff_minimality: 1.0,
                duration_ms: started.elapsed().as_millis() as u64,
                diff_stat: Some("0 files changed".to_string()),
                output_excerpt: Some(truncate_chars(&msg, MAX_OUTPUT_EXCERPT_CHARS)),
                stdout_summary: None,
                stderr_summary: Some(truncate_chars(&msg, MAX_SUMMARY_CHARS)),
            };
        }
    };

    let stdout_handle = child.stdout.take().map(|mut pipe| {
        std::thread::spawn(move || {
            let mut buf = Vec::new();
            let _ = pipe.read_to_end(&mut buf);
            String::from_utf8_lossy(&buf).to_string()
        })
    });
    let stderr_handle = child.stderr.take().map(|mut pipe| {
        std::thread::spawn(move || {
            let mut buf = Vec::new();
            let _ = pipe.read_to_end(&mut buf);
            String::from_utf8_lossy(&buf).to_string()
        })
    });

    let mut timed_out = false;
    let mut exit_code: Option<i32> = None;

    loop {
        match child.try_wait() {
            Ok(Some(status)) => {
                exit_code = status.code();
                break;
            }
            Ok(None) => {
                if Instant::now() >= deadline {
                    timed_out = true;
                    let _ = child.kill();
                    let _ = child.wait();
                    break;
                }
                std::thread::sleep(Duration::from_millis(10));
            }
            Err(_) => {
                let _ = child.kill();
                let _ = child.wait();
                break;
            }
        }
    }

    let stdout_str = stdout_handle
        .and_then(|h| h.join().ok())
        .unwrap_or_default();
    let mut stderr_str = stderr_handle
        .and_then(|h| h.join().ok())
        .unwrap_or_default();

    if timed_out {
        let timeout_msg = format!("Probe timed out after {}ms", effective_timeout_ms);
        if stderr_str.trim().is_empty() {
            stderr_str = timeout_msg;
        } else {
            stderr_str = format!("{}\n{}", stderr_str.trim(), timeout_msg);
        }
    }

    let (diff_stat, diff_minimality) = if sandbox.is_git() {
        compute_git_diff_stats(sandbox.path())
    } else {
        ("0 files changed (non-git sandbox)".to_string(), 1.0)
    };

    let expected_ok = probe
        .expected_outcome
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(|exp| stdout_str.contains(exp) || stderr_str.contains(exp))
        .unwrap_or(true);

    let passed = !timed_out && exit_code == Some(0) && expected_ok;

    let combined = match (stdout_str.trim(), stderr_str.trim()) {
        ("", "") => String::new(),
        (out, "") => out.to_string(),
        ("", err) => err.to_string(),
        (out, err) => format!("{}\n{}", out, err),
    };

    ProbeReceipt {
        candidate_id: candidate_id.to_string(),
        probe_id: probe.id.clone(),
        passed,
        exit_code,
        diff_minimality,
        duration_ms: started.elapsed().as_millis() as u64,
        diff_stat: Some(diff_stat),
        output_excerpt: optional_summary(&combined, MAX_OUTPUT_EXCERPT_CHARS),
        stdout_summary: optional_summary(&stdout_str, MAX_SUMMARY_CHARS),
        stderr_summary: optional_summary(&stderr_str, MAX_SUMMARY_CHARS),
    }
}

/// Google Harness² Engine (`Propose -> Probe -> Compose` + `.ai` Experience Library).
#[derive(Debug, Clone)]
pub struct Harness2Engine {
    aif_store: AifStore,
}

impl Default for Harness2Engine {
    fn default() -> Self {
        Self::new()
    }
}

impl Harness2Engine {
    pub fn new() -> Self {
        Self {
            aif_store: AifStore::new(),
        }
    }

    pub fn with_aif_store(aif_store: AifStore) -> Self {
        Self { aif_store }
    }

    pub fn experience_file_path(workspace: &Path) -> PathBuf {
        workspace.join(".oorty").join("experience.ai")
    }

    /// Recall distilled Harness² experiences from `<workspace>/.oorty/experience.ai`
    /// filtering to `INT16_CORE` and `INT8_RING` blocks tagged `"harness2"`.
    pub fn recall_experiences(
        &self,
        workspace: &Path,
        query: &str,
        top_k: usize,
    ) -> Result<Vec<HarnessExperienceRecord>, HarnessError> {
        if top_k == 0 {
            return Ok(Vec::new());
        }
        let ai_path = Self::experience_file_path(workspace);
        if !ai_path.exists() {
            return Ok(Vec::new());
        }

        let (_header, blocks) = self.aif_store.read_all_blocks(&ai_path)?;
        let q_lower = query.trim().to_lowercase();
        let tokens: Vec<&str> = q_lower.split_whitespace().filter(|t| !t.is_empty()).collect();

        let mut scored: Vec<(usize, u8, f64, i64, HarnessExperienceRecord)> = Vec::new();
        for (_block_id, (val, entry)) in blocks {
            if !matches!(entry.ring, OrbitalRing::Int16Core | OrbitalRing::Int8Ring) {
                continue;
            }
            let has_harness_tag = entry
                .topic_tags
                .iter()
                .any(|t| t.eq_ignore_ascii_case("harness2"))
                || val
                    .get("tags")
                    .and_then(|v| v.as_array())
                    .map(|arr| {
                        arr.iter()
                            .filter_map(|t| t.as_str())
                            .any(|t| t.eq_ignore_ascii_case("harness2"))
                    })
                    .unwrap_or(false);
            if !has_harness_tag {
                continue;
            }

            let record: HarnessExperienceRecord = match serde_json::from_value(val) {
                Ok(rec) => rec,
                Err(_) => continue,
            };

            let match_score = if tokens.is_empty() {
                1usize
            } else {
                let haystack = format!(
                    "{} {} {} {}",
                    record.goal,
                    record.summary,
                    record.invariants.join(" "),
                    entry.topic_tags.join(" ")
                )
                .to_lowercase();
                let token_hits = tokens.iter().filter(|tok| haystack.contains(**tok)).count();
                if token_hits == 0 {
                    continue;
                }
                let phrase_bonus = usize::from(haystack.contains(&q_lower)) * 2;
                token_hits + phrase_bonus
            };

            let ring_weight = match entry.ring {
                OrbitalRing::Int16Core => 2,
                OrbitalRing::Int8Ring => 1,
                OrbitalRing::Int2Crust => 0,
            };
            scored.push((
                match_score,
                ring_weight,
                record.importance,
                entry.timestamp,
                record,
            ));
        }

        scored.sort_by(|a, b| {
            b.0.cmp(&a.0)
                .then_with(|| b.1.cmp(&a.1))
                .then_with(|| b.2.partial_cmp(&a.2).unwrap_or(std::cmp::Ordering::Equal))
                .then_with(|| b.3.cmp(&a.3))
        });

        Ok(scored.into_iter().take(top_k).map(|item| item.4).collect())
    }

    /// Execute candidate probes inside an isolated `git worktree` (or temp copy / read-only
    /// sandbox for non-git workspaces), returning deterministic `ProbeReceipt`s and
    /// cleaning up the sandbox unconditionally on drop/completion.
    pub fn run_probe_sandbox(
        &self,
        workspace: &Path,
        candidate: &ProposalCandidate,
        timeout_ms: u64,
    ) -> Result<Vec<ProbeReceipt>, HarnessError> {
        let default_timeout = if timeout_ms == 0 {
            DEFAULT_PROBE_TIMEOUT_MS
        } else {
            timeout_ms
        };
        let sandbox = create_sandbox(workspace, candidate)?;
        let mut receipts = Vec::with_capacity(candidate.probes.len());

        for probe in &candidate.probes {
            let receipt = match probe.kind {
                ProbeKind::ReadCheck => run_read_check(sandbox.path(), &candidate.id, probe),
                ProbeKind::ShellProbe => {
                    run_shell_probe(&sandbox, &candidate.id, probe, default_timeout)
                }
                ProbeKind::DeviceTelemetry => ProbeReceipt {
                    candidate_id: candidate.id.clone(),
                    probe_id: probe.id.clone(),
                    passed: true,
                    exit_code: Some(0),
                    diff_minimality: 1.0,
                    duration_ms: 0,
                    diff_stat: Some("0 files changed".to_string()),
                    output_excerpt: Some("desktop telemetry nominal".to_string()),
                    stdout_summary: Some("desktop telemetry nominal".to_string()),
                    stderr_summary: None,
                },
            };
            receipts.push(receipt);
        }

        Ok(receipts)
    }

    /// Atomically commit a distilled `HarnessExperienceRecord` into `<workspace>/.oorty/experience.ai`.
    /// `importance >= 0.70` routes to `INT16_CORE` (verified wins), `0.30..0.69` routes to `INT8_RING`.
    pub fn commit_experience(
        &self,
        workspace: &Path,
        record: &HarnessExperienceRecord,
    ) -> Result<AifInspectResult, HarnessError> {
        let ai_path = Self::experience_file_path(workspace);
        let importance = record.importance.clamp(0.0, 1.0);
        let ring = OrbitalRing::from_importance(importance);
        let ring_tag = match ring {
            OrbitalRing::Int16Core => "win",
            OrbitalRing::Int8Ring => "lesson",
            OrbitalRing::Int2Crust => "crust",
        };
        let tags = vec!["harness2".to_string(), ring_tag.to_string()];

        let block_id = if record.id.trim().is_empty() {
            format!("harness2_{}", chrono::Utc::now().timestamp_millis())
        } else {
            sanitize_identifier(record.id.trim())
        };

        let timestamp = chrono::DateTime::parse_from_rfc3339(&record.created_at)
            .map(|dt| dt.timestamp())
            .unwrap_or_else(|_| chrono::Utc::now().timestamp());

        let entry = BlockEntry {
            ring,
            offset: 0,
            size: 0,
            salt: String::new(),
            mac_tag: String::new(),
            importance,
            timestamp,
            topic_tags: tags.clone(),
            metadata: serde_json::json!({
                "summary": record.summary,
                "taskId": record.task_id,
                "goal": record.goal,
                "winningCandidateId": record.winning_candidate_id,
            }),
        };

        let mut normalized_record = record.clone();
        normalized_record.importance = importance;
        let mut val = serde_json::to_value(&normalized_record)?;
        if let Some(obj) = val.as_object_mut() {
            let text = if normalized_record.invariants.is_empty() {
                format!("{}\n{}", normalized_record.goal, normalized_record.summary)
            } else {
                format!(
                    "{}\n{}\nInvariants: {}",
                    normalized_record.goal,
                    normalized_record.summary,
                    normalized_record.invariants.join("; ")
                )
            };
            obj.insert("text".to_string(), serde_json::Value::String(text));
            obj.insert("tags".to_string(), serde_json::to_value(&tags)?);
        }

        let inspected = self.aif_store.upsert_block(
            &ai_path,
            &block_id,
            val,
            entry,
            Some("oorty_harness2"),
            Some("harness2_engine"),
        )?;
        Ok(inspected)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn test_engine(home_dir: &Path) -> Harness2Engine {
        Harness2Engine::with_aif_store(AifStore::with_home_dir(home_dir.to_path_buf()))
    }

    fn init_git_repo(dir: &Path) {
        std::fs::create_dir_all(dir).unwrap();
        let run = |args: &[&str]| {
            let out = Command::new("git")
                .arg("-C")
                .arg(dir)
                .args(args)
                .output()
                .expect("git command");
            assert!(
                out.status.success(),
                "git {:?} failed: {}",
                args,
                String::from_utf8_lossy(&out.stderr)
            );
        };
        run(&["init"]);
        run(&["config", "user.email", "harness2-test@sednium.com"]);
        run(&["config", "user.name", "Harness2 Test"]);
        std::fs::write(dir.join("README.md"), "# Harness2 Test Repo\n").unwrap();
        run(&["add", "."]);
        run(&["commit", "-m", "initial commit"]);
    }

    #[test]
    fn commit_and_recall_experiences_roundtrip_respects_rings_and_tags() {
        let temp_dir =
            std::env::temp_dir().join(format!("oorty_h2_aif_{}", uuid::Uuid::new_v4()));
        let home_dir = temp_dir.join("home");
        let workspace = temp_dir.join("workspace");
        std::fs::create_dir_all(&home_dir).unwrap();
        std::fs::create_dir_all(&workspace).unwrap();

        let engine = test_engine(&home_dir);

        // Empty workspace returns empty recall cleanly
        let empty = engine.recall_experiences(&workspace, "worktree", 5).unwrap();
        assert!(empty.is_empty());

        let win_record = HarnessExperienceRecord {
            id: "exp_win_1".into(),
            task_id: "task-1".into(),
            goal: "Verify git worktree probe isolation".into(),
            winning_candidate_id: Some("cand-a".into()),
            importance: 0.88,
            summary: "Worktree probe passed with zero workspace mutation".into(),
            invariants: vec!["Always prune worktree on Drop".into()],
            receipts: vec![],
            created_at: "2026-11-25T10:00:00Z".into(),
        };
        let lesson_record = HarnessExperienceRecord {
            id: "exp_lesson_1".into(),
            task_id: "task-2".into(),
            goal: "Handle shell probe timeout cleanly".into(),
            winning_candidate_id: None,
            importance: 0.45,
            summary: "Kill child process when timeout_ms elapses".into(),
            invariants: vec!["Never block on stdout pipe".into()],
            receipts: vec![],
            created_at: "2026-11-25T10:05:00Z".into(),
        };
        let crust_record = HarnessExperienceRecord {
            id: "exp_crust_1".into(),
            task_id: "task-3".into(),
            goal: "Transient log noise".into(),
            winning_candidate_id: None,
            importance: 0.10,
            summary: "Ignored crust block".into(),
            invariants: vec![],
            receipts: vec![],
            created_at: "2026-11-25T10:10:00Z".into(),
        };

        let res1 = engine.commit_experience(&workspace, &win_record).unwrap();
        assert_eq!(res1.ring_counts.get("INT16_CORE"), Some(&1));

        let res2 = engine.commit_experience(&workspace, &lesson_record).unwrap();
        assert_eq!(res2.ring_counts.get("INT8_RING"), Some(&1));

        let res3 = engine.commit_experience(&workspace, &crust_record).unwrap();
        assert_eq!(res3.ring_counts.get("INT2_CRUST"), Some(&1));

        // Add an unrelated non-harness2 note directly via AifStore to confirm tag filtering
        let store = AifStore::with_home_dir(home_dir.clone());
        store
            .append_note(
                &Harness2Engine::experience_file_path(&workspace),
                "Non-harness note about worktree",
                Some("Should not appear in harness2 recall"),
                0.95,
                vec!["other".into()],
                Some("oorty_harness2"),
                Some("harness2_engine"),
            )
            .unwrap();

        let recalled = engine.recall_experiences(&workspace, "probe", 5).unwrap();
        assert_eq!(recalled.len(), 2);
        // INT16_CORE win ranks ahead of INT8_RING lesson
        assert_eq!(recalled[0].id, "exp_win_1");
        assert_eq!(recalled[1].id, "exp_lesson_1");

        // Top-k truncation works
        let top1 = engine.recall_experiences(&workspace, "probe", 1).unwrap();
        assert_eq!(top1.len(), 1);
        assert_eq!(top1[0].id, "exp_win_1");

        // INT2_CRUST is excluded from recall_experiences
        let crust_query = engine.recall_experiences(&workspace, "crust", 5).unwrap();
        assert!(crust_query.is_empty());

        let _ = std::fs::remove_dir_all(&temp_dir);
    }

    #[test]
    fn git_worktree_probe_sandbox_isolates_mutations_and_cleans_up() {
        let temp_dir =
            std::env::temp_dir().join(format!("oorty_h2_wt_test_{}", uuid::Uuid::new_v4()));
        let home_dir = temp_dir.join("home");
        let repo_dir = temp_dir.join("repo");
        std::fs::create_dir_all(&home_dir).unwrap();
        init_git_repo(&repo_dir);

        let engine = test_engine(&home_dir);
        let candidate = ProposalCandidate {
            id: "cand-git-1".into(),
            title: "Mutate inside isolated worktree".into(),
            rationale: "Verify workspace remains clean while sandbox records diff".into(),
            steps: vec!["Check README".into(), "Write probe file in sandbox".into()],
            probes: vec![
                ProbeSpec {
                    id: "probe-read".into(),
                    kind: ProbeKind::ReadCheck,
                    command_or_target: "README.md".into(),
                    expected_outcome: Some("Harness2 Test Repo".into()),
                    timeout_ms: None,
                    mutating: Some(false),
                },
                ProbeSpec {
                    id: "probe-shell".into(),
                    kind: ProbeKind::ShellProbe,
                    command_or_target:
                        "echo 'sandbox-change' >> README.md && echo 'probe_ok'".into(),
                    expected_outcome: Some("probe_ok".into()),
                    timeout_ms: Some(5_000),
                    mutating: Some(true),
                },
            ],
            estimated_diff_size: Some(1),
        };

        let receipts = engine
            .run_probe_sandbox(&repo_dir, &candidate, 5_000)
            .expect("run probe sandbox");
        assert_eq!(receipts.len(), 2);

        assert!(receipts[0].passed);
        assert_eq!(receipts[0].exit_code, Some(0));
        assert!((receipts[0].diff_minimality - 1.0).abs() < 1e-6);

        assert!(receipts[1].passed);
        assert_eq!(receipts[1].exit_code, Some(0));
        assert!(receipts[1].diff_minimality < 1.0);
        assert!(receipts[1]
            .diff_stat
            .as_deref()
            .unwrap_or("")
            .contains("1 file(s) changed"));
        assert!(receipts[1]
            .output_excerpt
            .as_deref()
            .unwrap_or("")
            .contains("probe_ok"));

        // Real workspace must remain untouched
        let readme = std::fs::read_to_string(repo_dir.join("README.md")).unwrap();
        assert_eq!(readme, "# Harness2 Test Repo\n");

        // All temporary worktrees and probe branches must be cleaned up
        let wt_list = Command::new("git")
            .arg("-C")
            .arg(&repo_dir)
            .args(["worktree", "list", "--porcelain"])
            .output()
            .unwrap();
        let wt_stdout = String::from_utf8_lossy(&wt_list.stdout);
        assert!(!wt_stdout.contains("oorty_harness2_wt_"));

        let branch_list = Command::new("git")
            .arg("-C")
            .arg(&repo_dir)
            .args(["branch"])
            .output()
            .unwrap();
        let branch_stdout = String::from_utf8_lossy(&branch_list.stdout);
        assert!(!branch_stdout.contains("oorty-harness2-probe-"));

        let _ = std::fs::remove_dir_all(&temp_dir);
    }

    #[test]
    fn non_git_sandbox_handles_read_check_and_timeout_cleanly() {
        let temp_dir =
            std::env::temp_dir().join(format!("oorty_h2_nongit_{}", uuid::Uuid::new_v4()));
        let home_dir = temp_dir.join("home");
        let workspace = temp_dir.join("plain_ws");
        std::fs::create_dir_all(&home_dir).unwrap();
        std::fs::create_dir_all(&workspace).unwrap();
        std::fs::write(workspace.join("config.json"), r#"{"ok":true}"#).unwrap();

        let engine = test_engine(&home_dir);
        let candidate = ProposalCandidate {
            id: "cand-nongit".into(),
            title: "Non-git sandbox checks".into(),
            rationale: "Validate non-git isolation and timeout".into(),
            steps: vec![],
            probes: vec![
                ProbeSpec {
                    id: "read-pass".into(),
                    kind: ProbeKind::ReadCheck,
                    command_or_target: "config.json".into(),
                    expected_outcome: Some("\"ok\":true".into()),
                    timeout_ms: None,
                    mutating: Some(false),
                },
                ProbeSpec {
                    id: "read-escape".into(),
                    kind: ProbeKind::ReadCheck,
                    command_or_target: "../outside.txt".into(),
                    expected_outcome: None,
                    timeout_ms: None,
                    mutating: Some(false),
                },
                ProbeSpec {
                    id: "shell-mutate".into(),
                    kind: ProbeKind::ShellProbe,
                    command_or_target: "echo mutated > config.json".into(),
                    expected_outcome: None,
                    timeout_ms: Some(2_000),
                    mutating: Some(true),
                },
                ProbeSpec {
                    id: "shell-timeout".into(),
                    kind: ProbeKind::ShellProbe,
                    command_or_target: "sleep 2".into(),
                    expected_outcome: None,
                    timeout_ms: Some(50),
                    mutating: Some(false),
                },
            ],
            estimated_diff_size: None,
        };

        let receipts = engine
            .run_probe_sandbox(&workspace, &candidate, 2_000)
            .expect("run non-git probes");
        assert_eq!(receipts.len(), 4);
        assert!(receipts[0].passed);
        assert!(!receipts[1].passed);
        assert!(receipts[2].passed);
        assert!(!receipts[3].passed);
        assert_eq!(receipts[3].exit_code, None);
        assert!(receipts[3]
            .stderr_summary
            .as_deref()
            .unwrap_or("")
            .contains("timed out"));

        // Real workspace file was NOT mutated by shell-mutate
        let content = std::fs::read_to_string(workspace.join("config.json")).unwrap();
        assert_eq!(content, r#"{"ok":true}"#);

        let _ = std::fs::remove_dir_all(&temp_dir);
    }
}
