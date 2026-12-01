use thiserror::Error;

pub type Result<T> = std::result::Result<T, OortyError>;

#[derive(Error, Debug)]
pub enum OortyError {
    #[error("I/O error: {0}")]
    Io(#[from] std::io::Error),

    #[error("Serialization error: {0}")]
    Serialization(#[from] serde_json::Error),

    #[error("Database error: {0}")]
    Database(String),

    #[error("Process error: {0}")]
    Process(String),

    #[error("Terminal error: {0}")]
    Terminal(String),

    #[error("File error: {0}")]
    File(String),

    #[error("Git error: {0}")]
    Git(String),

    #[error("GGUF model supervisor error: {0}")]
    Gguf(String),

    #[error("LAN sync error: {0}")]
    Sync(String),

    #[error("Configuration error: {0}")]
    Config(String),

    #[error("Internal error: {0}")]
    Internal(String),
}

impl serde::Serialize for OortyError {
    fn serialize<S>(&self, serializer: S) -> std::result::Result<S::Ok, S::Error>
    where
        S: serde::Serializer,
    {
        serializer.serialize_str(&self.to_string())
    }
}
