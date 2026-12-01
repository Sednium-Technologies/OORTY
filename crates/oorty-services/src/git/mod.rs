use git2::{DiffOptions, Repository, StatusOptions};
use oorty_core::error::{OortyError, Result};
use serde::{Deserialize, Serialize};
use std::path::Path;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct GitFileStatus {
    pub path: String,
    pub status: String,
    pub is_staged: bool,
}

pub struct GitService;

impl Default for GitService {
    fn default() -> Self {
        Self::new()
    }
}

impl GitService {
    pub fn new() -> Self {
        Self
    }

    pub fn status(&self, repo_path: &Path) -> Result<Vec<GitFileStatus>> {
        let repo = Repository::discover(repo_path)
            .map_err(|e| OortyError::Git(format!("Failed to open repository: {}", e)))?;

        let mut opts = StatusOptions::new();
        opts.include_untracked(true).recurse_untracked_dirs(true);

        let statuses = repo
            .statuses(Some(&mut opts))
            .map_err(|e| OortyError::Git(format!("Failed to get statuses: {}", e)))?;

        let mut results = Vec::new();
        for entry in statuses.iter() {
            let status = entry.status();
            let path = entry.path().unwrap_or("").to_string();
            let is_staged = status.is_index_new()
                || status.is_index_modified()
                || status.is_index_deleted()
                || status.is_index_renamed()
                || status.is_index_typechange();

            let status_str = if status.is_wt_new() || status.is_index_new() {
                "new"
            } else if status.is_wt_modified() || status.is_index_modified() {
                "modified"
            } else if status.is_wt_deleted() || status.is_index_deleted() {
                "deleted"
            } else if status.is_wt_renamed() || status.is_index_renamed() {
                "renamed"
            } else {
                "unknown"
            };

            results.push(GitFileStatus {
                path,
                status: status_str.to_string(),
                is_staged,
            });
        }

        Ok(results)
    }

    pub fn diff(&self, repo_path: &Path) -> Result<String> {
        let repo = Repository::discover(repo_path)
            .map_err(|e| OortyError::Git(format!("Failed to open repository: {}", e)))?;

        let mut diff_opts = DiffOptions::new();
        let diff = repo
            .diff_index_to_workdir(None, Some(&mut diff_opts))
            .map_err(|e| OortyError::Git(format!("Failed to compute diff: {}", e)))?;

        let mut diff_output = Vec::new();
        diff.print(git2::DiffFormat::Patch, |_delta, _hunk, line| {
            diff_output.extend_from_slice(line.content());
            true
        })
        .map_err(|e| OortyError::Git(format!("Failed to print diff: {}", e)))?;

        String::from_utf8(diff_output)
            .map_err(|e| OortyError::Git(format!("Invalid UTF-8 diff output: {}", e)))
    }

    pub fn branches(&self, repo_path: &Path) -> Result<Vec<String>> {
        let repo = Repository::discover(repo_path)
            .map_err(|e| OortyError::Git(format!("Failed to open repository: {}", e)))?;

        let branches = repo
            .branches(None)
            .map_err(|e| OortyError::Git(format!("Failed to list branches: {}", e)))?;

        let mut list = Vec::new();
        for b in branches {
            let (branch, _) = b.map_err(|e| OortyError::Git(e.to_string()))?;
            if let Ok(Some(name)) = branch.name() {
                list.push(name.to_string());
            }
        }
        Ok(list)
    }
}
