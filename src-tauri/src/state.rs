use std::path::PathBuf;
use std::sync::Arc;
use std::time::Duration;

use rusqlite::Connection;

#[derive(Clone)]
pub struct AppState {
    pub db_path: PathBuf,
    pub data_dir: PathBuf,
    pub http: reqwest::Client,
    /// Serializes Spotify token refreshes across parallel API calls.
    pub refresh_lock: Arc<tokio::sync::Mutex<()>>,
}

impl AppState {
    pub fn new(data_dir: PathBuf) -> Result<Self, String> {
        std::fs::create_dir_all(&data_dir)
            .map_err(|e| format!("Could not create app data folder: {e}"))?;
        let db_path = data_dir.join("square-desktop.db");
        crate::db::open(&db_path).map_err(|e| format!("Could not open database: {e}"))?;
        let http = reqwest::Client::builder()
            .user_agent(
                "SquareDesktop/1.0 (Windows music player; https://github.com/square-desktop)",
            )
            .connect_timeout(Duration::from_secs(7))
            .timeout(Duration::from_secs(16))
            .build()
            .map_err(|e| format!("Could not create HTTP client: {e}"))?;
        Ok(Self {
            db_path,
            data_dir,
            http,
            refresh_lock: Arc::new(tokio::sync::Mutex::new(())),
        })
    }

    pub fn db(&self) -> Result<Connection, String> {
        crate::db::open(&self.db_path).map_err(|e| format!("Database error: {e}"))
    }
}
