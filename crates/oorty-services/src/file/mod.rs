use ignore::WalkBuilder;
use notify::{Event, RecommendedWatcher, RecursiveMode, Watcher};
use oorty_core::error::{OortyError, Result};
use serde::{Deserialize, Serialize};
use std::fs::File;
use std::io::{Read, Seek, SeekFrom};
use std::path::Path;
use std::time::SystemTime;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FileEntry {
    pub path: String,
    pub name: String,
    pub is_dir: bool,
    pub size: u64,
    pub modified_ms: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DirectoryStats {
    pub total_files: usize,
    pub total_dirs: usize,
    pub total_size_bytes: u64,
}

pub struct FileService;

impl Default for FileService {
    fn default() -> Self {
        Self::new()
    }
}

impl FileService {
    pub fn new() -> Self {
        Self
    }

    pub fn walk_directory(&self, root: &Path, max_depth: Option<usize>) -> Result<Vec<FileEntry>> {
        let mut builder = WalkBuilder::new(root);
        builder.hidden(false);
        builder.git_ignore(true);
        builder.git_global(true);
        builder.git_exclude(true);
        if let Some(depth) = max_depth {
            builder.max_depth(Some(depth));
        }

        let mut entries = Vec::new();
        for result in builder.build() {
            let entry = result.map_err(|e| OortyError::Io(std::io::Error::other(e)))?;
            let path = entry.path();
            if path == root {
                continue;
            }
            let metadata = entry.metadata().map_err(|e| OortyError::Io(std::io::Error::other(e)))?;
            let modified_ms = metadata
                .modified()
                .ok()
                .and_then(|t| t.duration_since(SystemTime::UNIX_EPOCH).ok())
                .map(|d| d.as_millis() as u64)
                .unwrap_or(0);

            entries.push(FileEntry {
                path: path.to_string_lossy().to_string(),
                name: entry.file_name().to_string_lossy().to_string(),
                is_dir: metadata.is_dir(),
                size: metadata.len(),
                modified_ms,
            });
        }
        Ok(entries)
    }

    pub fn get_directory_stats(&self, root: &Path) -> Result<DirectoryStats> {
        let mut builder = WalkBuilder::new(root);
        builder.git_ignore(true);
        let mut total_files = 0;
        let mut total_dirs = 0;
        let mut total_size_bytes = 0;

        for entry in builder.build().flatten() {
            let path = entry.path();
            if path == root {
                continue;
            }
            if let Ok(meta) = entry.metadata() {
                if meta.is_dir() {
                    total_dirs += 1;
                } else {
                    total_files += 1;
                    total_size_bytes += meta.len();
                }
            }
        }

        Ok(DirectoryStats {
            total_files,
            total_dirs,
            total_size_bytes,
        })
    }

    pub fn watch_directory<F>(&self, root: &Path, callback: F) -> Result<RecommendedWatcher>
    where
        F: Fn(notify::Result<Event>) + Send + Sync + 'static,
    {
        let mut watcher = RecommendedWatcher::new(callback, notify::Config::default())
            .map_err(|e| OortyError::Internal(format!("Failed to create file watcher: {}", e)))?;
        watcher
            .watch(root, RecursiveMode::Recursive)
            .map_err(|e| OortyError::Internal(format!("Failed to watch directory: {}", e)))?;
        Ok(watcher)
    }

    pub fn read_text_file(
        &self,
        path: &Path,
        offset: Option<usize>,
        length: Option<usize>,
    ) -> Result<String> {
        let content = std::fs::read_to_string(path)?;
        if offset.is_none() && length.is_none() {
            return Ok(content);
        }
        let start = offset.unwrap_or(0);
        let chars: Vec<char> = content.chars().collect();
        if start >= chars.len() {
            return Ok(String::new());
        }
        let end = match length {
            Some(len) => (start + len).min(chars.len()),
            None => chars.len(),
        };
        Ok(chars[start..end].iter().collect())
    }

    pub fn read_binary_range(
        &self,
        path: &Path,
        offset: u64,
        length: usize,
    ) -> Result<Vec<u8>> {
        let mut file = File::open(path)?;
        file.seek(SeekFrom::Start(offset))?;
        let mut buffer = vec![0u8; length];
        let bytes_read = file.read(&mut buffer)?;
        buffer.truncate(bytes_read);
        Ok(buffer)
    }

    pub fn write_file(&self, path: &Path, content: &str) -> Result<()> {
        if let Some(parent) = path.parent() {
            if !parent.exists() {
                std::fs::create_dir_all(parent)?;
            }
        }
        std::fs::write(path, content)?;
        Ok(())
    }

    pub fn ensure_dir(&self, path: &Path) -> Result<()> {
        std::fs::create_dir_all(path)?;
        Ok(())
    }

    pub fn check_files_exist(&self, paths: &[String]) -> Result<Vec<(String, bool)>> {
        let mut results = Vec::with_capacity(paths.len());
        for p in paths {
            let exists = Path::new(p).exists();
            results.push((p.clone(), exists));
        }
        Ok(results)
    }
}
