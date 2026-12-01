use oorty_core::config::get_app_data_dir;
use oorty_core::error::{OortyError, Result};
use rusqlite::{params, Connection};
use std::sync::{Arc, Mutex};

pub struct DatabaseService {
    conn: Arc<Mutex<Connection>>,
}

impl DatabaseService {
    pub fn new() -> Result<Self> {
        let db_path = get_app_data_dir()?.join("oorty.db");
        let conn = Connection::open(db_path)
            .map_err(|e| OortyError::Database(format!("Failed to open SQLite db: {}", e)))?;
        Self::from_connection(conn)
    }

    pub fn new_in_memory() -> Result<Self> {
        let conn = Connection::open_in_memory()
            .map_err(|e| OortyError::Database(format!("Failed to open in-memory SQLite db: {}", e)))?;
        Self::from_connection(conn)
    }

    fn from_connection(conn: Connection) -> Result<Self> {

        conn.execute_batch(
            "PRAGMA journal_mode = WAL;
             PRAGMA synchronous = NORMAL;
             PRAGMA foreign_keys = ON;",
        )
        .map_err(|e| OortyError::Database(format!("Failed to configure PRAGMAs: {}", e)))?;

        conn.execute(
            "CREATE TABLE IF NOT EXISTS settings (
                key TEXT PRIMARY KEY,
                value TEXT NOT NULL,
                updated_at INTEGER NOT NULL
            );",
            [],
        )
        .map_err(|e| OortyError::Database(format!("Failed to create settings table: {}", e)))?;

        conn.execute(
            "CREATE TABLE IF NOT EXISTS workspace_history (
                path TEXT PRIMARY KEY,
                name TEXT NOT NULL,
                purpose TEXT NOT NULL,
                last_opened_at INTEGER NOT NULL
            );",
            [],
        )
        .map_err(|e| OortyError::Database(format!("Failed to create workspace table: {}", e)))?;

        Ok(Self {
            conn: Arc::new(Mutex::new(conn)),
        })
    }

    pub fn get_setting(&self, key: &str) -> Result<Option<String>> {
        let conn = self.conn.lock().unwrap();
        let mut stmt = conn
            .prepare("SELECT value FROM settings WHERE key = ?1")
            .map_err(|e| OortyError::Database(e.to_string()))?;

        let mut rows = stmt
            .query([key])
            .map_err(|e| OortyError::Database(e.to_string()))?;

        if let Some(row) = rows.next().map_err(|e| OortyError::Database(e.to_string()))? {
            let val: String = row.get(0).map_err(|e| OortyError::Database(e.to_string()))?;
            Ok(Some(val))
        } else {
            Ok(None)
        }
    }

    pub fn set_setting(&self, key: &str, value: &str) -> Result<()> {
        let conn = self.conn.lock().unwrap();
        let now = chrono::Utc::now().timestamp_millis();
        conn.execute(
            "INSERT INTO settings (key, value, updated_at) VALUES (?1, ?2, ?3)
             ON CONFLICT(key) DO UPDATE SET value = ?2, updated_at = ?3",
            params![key, value, now],
        )
        .map_err(|e| OortyError::Database(e.to_string()))?;
        Ok(())
    }

    pub fn get_all_settings(&self) -> Result<Vec<(String, String)>> {
        let conn = self.conn.lock().unwrap();
        let mut stmt = conn
            .prepare("SELECT key, value FROM settings")
            .map_err(|e| OortyError::Database(e.to_string()))?;

        let rows = stmt
            .query_map([], |row| Ok((row.get(0)?, row.get(1)?)))
            .map_err(|e| OortyError::Database(e.to_string()))?;

        let mut results = Vec::new();
        for r in rows {
            results.push(r.map_err(|e| OortyError::Database(e.to_string()))?);
        }
        Ok(results)
    }
}
