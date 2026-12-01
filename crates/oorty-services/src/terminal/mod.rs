use oorty_core::error::{OortyError, Result};
use portable_pty::{
    native_pty_system, ChildKiller, CommandBuilder, MasterPty, PtySize as NativePtySize,
};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::io::{Read, Write};
use std::path::PathBuf;
use std::sync::{Arc, Mutex};
use tokio::sync::broadcast;

#[derive(Debug, Clone, Copy, Serialize, Deserialize)]
pub struct PtySize {
    pub rows: u16,
    pub cols: u16,
}

pub struct PtySession {
    pub id: String,
    pub master: Box<dyn MasterPty + Send>,
    pub writer: Arc<Mutex<Box<dyn Write + Send>>>,
    pub output_tx: broadcast::Sender<Vec<u8>>,
    killer: Box<dyn ChildKiller + Send + Sync>,
}

pub struct PtyManager {
    sessions: Arc<Mutex<HashMap<String, PtySession>>>,
}

impl Default for PtyManager {
    fn default() -> Self {
        Self::new()
    }
}

impl PtyManager {
    pub fn new() -> Self {
        Self {
            sessions: Arc::new(Mutex::new(HashMap::new())),
        }
    }

    pub fn create_terminal(
        &self,
        id: String,
        cols: u16,
        rows: u16,
        cwd: Option<PathBuf>,
        shell: Option<String>,
    ) -> Result<(
        broadcast::Receiver<Vec<u8>>,
        broadcast::Receiver<i32>,
    )> {
        let pty_system = native_pty_system();
        let pair = pty_system
            .openpty(NativePtySize {
                rows,
                cols,
                pixel_width: 0,
                pixel_height: 0,
            })
            .map_err(|e| OortyError::Terminal(format!("Failed to open PTY: {}", e)))?;

        let shell_cmd = shell.unwrap_or_else(|| {
            if cfg!(target_os = "windows") {
                std::env::var("COMSPEC").unwrap_or_else(|_| "powershell.exe".to_string())
            } else {
                std::env::var("SHELL").unwrap_or_else(|_| "/bin/bash".to_string())
            }
        });

        let mut cmd = CommandBuilder::new(shell_cmd);
        if let Some(dir) = cwd {
            cmd.cwd(dir);
        }

        let mut child = pair
            .slave
            .spawn_command(cmd)
            .map_err(|e| OortyError::Terminal(format!("Failed to spawn shell: {}", e)))?;
        let killer = child.clone_killer();

        let mut reader = pair
            .master
            .try_clone_reader()
            .map_err(|e| OortyError::Terminal(format!("Failed to clone master reader: {}", e)))?;
        let writer = pair
            .master
            .take_writer()
            .map_err(|e| OortyError::Terminal(format!("Failed to take master writer: {}", e)))?;

        let (tx, rx) = broadcast::channel(1024);
        let tx_clone = tx.clone();
        let (exit_tx, exit_rx) = broadcast::channel(16);

        std::thread::spawn(move || {
            match child.wait() {
                Ok(status) => {
                    let _ = exit_tx.send(status.exit_code() as i32);
                }
                Err(_) => {
                    let _ = exit_tx.send(-1);
                }
            }
        });

        std::thread::spawn(move || {
            let mut buf = [0u8; 4096];
            loop {
                match reader.read(&mut buf) {
                    Ok(0) => break,
                    Ok(n) => {
                        if tx_clone.send(buf[..n].to_vec()).is_err() {
                            break;
                        }
                    }
                    Err(_) => break,
                }
            }
        });

        let session = PtySession {
            id: id.clone(),
            master: pair.master,
            writer: Arc::new(Mutex::new(writer)),
            output_tx: tx,
            killer,
        };

        self.sessions.lock().unwrap().insert(id, session);
        Ok((rx, exit_rx))
    }

    pub fn write_terminal(&self, id: &str, data: &[u8]) -> Result<()> {
        let sessions = self.sessions.lock().unwrap();
        let session = sessions
            .get(id)
            .ok_or_else(|| OortyError::Terminal(format!("Terminal session '{}' not found", id)))?;
        let mut writer = session.writer.lock().unwrap();
        writer
            .write_all(data)
            .map_err(|e| OortyError::Terminal(format!("Failed to write to terminal: {}", e)))?;
        writer
            .flush()
            .map_err(|e| OortyError::Terminal(format!("Failed to flush terminal: {}", e)))?;
        Ok(())
    }

    pub fn resize_terminal(&self, id: &str, cols: u16, rows: u16) -> Result<()> {
        let sessions = self.sessions.lock().unwrap();
        let session = sessions
            .get(id)
            .ok_or_else(|| OortyError::Terminal(format!("Terminal session '{}' not found", id)))?;
        session
            .master
            .resize(NativePtySize {
                rows,
                cols,
                pixel_width: 0,
                pixel_height: 0,
            })
            .map_err(|e| OortyError::Terminal(format!("Failed to resize PTY: {}", e)))?;
        Ok(())
    }

    pub fn close_terminal(&self, id: &str) -> Result<()> {
        if let Some(mut session) = self.sessions.lock().unwrap().remove(id) {
            let _ = session.killer.kill();
        }
        Ok(())
    }
}
