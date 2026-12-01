use notify::{Event, EventKind, RecommendedWatcher, RecursiveMode, Watcher};
use oorty_core::error::{OortyError, Result};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::path::Path;
use std::sync::{Arc, Mutex};

/// 与 shared/protocol.ts 的 FileWatchEvent 对齐；changedPath 在底层无法确认时省略。
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FileWatchEvent {
    pub dir_path: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub changed_path: Option<String>,
}

type EventHandler = Arc<dyn Fn(FileWatchEvent) + Send + Sync + 'static>;

pub struct FileWatcherService {
    watchers: Mutex<HashMap<String, RecommendedWatcher>>,
}

impl Default for FileWatcherService {
    fn default() -> Self {
        Self::new()
    }
}

impl FileWatcherService {
    pub fn new() -> Self {
        Self {
            watchers: Mutex::new(HashMap::new()),
        }
    }

    /// 开始监视路径。返回的 watcherId 用于 unwatch 与按 id 订阅事件。
    pub fn watch<F>(&self, id: &str, path: &Path, recursive: bool, on_event: F) -> Result<()>
    where
        F: Fn(FileWatchEvent) + Send + Sync + 'static,
    {
        if !path.exists() {
            return Err(OortyError::File(format!(
                "Watch path does not exist: {}",
                path.display()
            )));
        }

        let watched_dir = path.to_string_lossy().to_string();
        let handler: EventHandler = Arc::new(on_event);

        let mut watcher = notify::recommended_watcher(move |result: notify::Result<Event>| {
            let Ok(event) = result else { return };
            // 访问事件（打开/关闭/读取）不代表内容变化，直接忽略，避免刷新风暴。
            if matches!(event.kind, EventKind::Access(_)) {
                return;
            }
            let changed_path = if event.paths.len() == 1 {
                event
                    .paths
                    .first()
                    .map(|path| path.to_string_lossy().to_string())
            } else {
                None
            };
            handler(FileWatchEvent {
                dir_path: watched_dir.clone(),
                changed_path,
            });
        })
        .map_err(|e| OortyError::File(format!("Failed to create watcher: {e}")))?;

        watcher
            .watch(
                path,
                if recursive {
                    RecursiveMode::Recursive
                } else {
                    RecursiveMode::NonRecursive
                },
            )
            .map_err(|e| OortyError::File(format!("Failed to watch path: {e}")))?;

        let mut watchers = self
            .watchers
            .lock()
            .map_err(|_| OortyError::File("File watcher lock poisoned".to_string()))?;
        watchers.insert(id.to_string(), watcher);
        Ok(())
    }

    pub fn unwatch(&self, id: &str) -> Result<()> {
        let mut watchers = self
            .watchers
            .lock()
            .map_err(|_| OortyError::File("File watcher lock poisoned".to_string()))?;
        watchers.remove(id);
        Ok(())
    }

    pub fn dispose_all(&self) {
        if let Ok(mut watchers) = self.watchers.lock() {
            watchers.clear();
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::mpsc;
    use std::time::Duration;

    #[test]
    fn watch_emits_change_events() {
        let dir = std::env::temp_dir().join(format!("oorty-watch-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&dir).unwrap();

        let service = FileWatcherService::new();
        let (tx, rx) = mpsc::channel();
        service
            .watch("test", &dir, false, move |event| {
                let _ = tx.send(event);
            })
            .unwrap();

        std::fs::write(dir.join("a.txt"), b"hi").unwrap();
        let event = rx.recv_timeout(Duration::from_secs(5)).unwrap();
        assert_eq!(event.dir_path, dir.to_string_lossy());

        service.unwatch("test").unwrap();
        std::fs::remove_dir_all(&dir).ok();
    }
}
