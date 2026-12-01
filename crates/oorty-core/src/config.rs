use crate::error::{OortyError, Result};
use serde::{Deserialize, Serialize};
use std::path::PathBuf;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AppConfig {
    pub app_name: String,
    pub locale: String,
    pub theme: String,
    pub lan_sync_port: u16,
    pub gguf_default_port: u16,
}

impl Default for AppConfig {
    fn default() -> Self {
        Self {
            app_name: "Oorty".to_string(),
            locale: "en-US".to_string(),
            theme: "zai-dark".to_string(),
            lan_sync_port: 3842,
            gguf_default_port: 8080,
        }
    }
}

pub fn get_home_dir() -> Option<PathBuf> {
    dirs::home_dir()
}

pub fn get_app_data_dir() -> Result<PathBuf> {
    let base = dirs::data_local_dir()
        .or_else(dirs::home_dir)
        .ok_or_else(|| OortyError::Config("Cannot determine user data directory".into()))?;
    let path = base.join(".oorty");
    if !path.exists() {
        std::fs::create_dir_all(&path)?;
    }
    Ok(path)
}

pub fn load_config() -> Result<AppConfig> {
    let config_path = get_app_data_dir()?.join("config.json");
    if !config_path.exists() {
        let config = AppConfig::default();
        save_config(&config)?;
        return Ok(config);
    }
    let data = std::fs::read_to_string(config_path)?;
    let config: AppConfig = serde_json::from_str(&data)?;
    Ok(config)
}

pub fn save_config(config: &AppConfig) -> Result<()> {
    let config_path = get_app_data_dir()?.join("config.json");
    let json = serde_json::to_string_pretty(config)?;
    std::fs::write(config_path, json)?;
    Ok(())
}
