/// Local configuration management.
/// Handles reading/writing the small local config file that stores:
/// - Session token (so the user isn't asked to log in every launch)
/// - setup_done flag (first-run Chromium download status)
/// - User's own query list content (working list, not shared data)
///
/// This is NOT the leads database — leads are always centralized via the API.

use serde::{Deserialize, Serialize};
use std::fs;
use std::path::PathBuf;

const CONFIG_FILENAME: &str = "lead_scraper_config.json";

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct AppConfig {
    #[serde(default)]
    pub session_token: Option<String>,
    #[serde(default)]
    pub user_id: Option<String>,
    #[serde(default)]
    pub setup_done: bool,
    #[serde(default)]
    pub api_base_url: Option<String>,
    #[serde(default)]
    pub browser_path: Option<String>,
}

impl Default for AppConfig {
    fn default() -> Self {
        Self {
            session_token: None,
            user_id: None,
            setup_done: false,
            api_base_url: Some("https://backend-central-api.onrender.com".to_string()),
            browser_path: None,
        }
    }
}

impl AppConfig {
    /// Returns the path to the config file in the user's home directory.
    fn config_path() -> PathBuf {
        let home = dirs_next().unwrap_or_else(|| PathBuf::from("."));
        home.join(".lead_scraper").join(CONFIG_FILENAME)
    }

    /// Load config from disk. Returns default config if file doesn't exist.
    pub fn load() -> Self {
        let path = Self::config_path();
        if path.exists() {
            match fs::read_to_string(&path) {
                Ok(content) => {
                    serde_json::from_str(&content).unwrap_or_default()
                }
                Err(_) => Self::default(),
            }
        } else {
            Self::default()
        }
    }

    /// Save config to disk. Creates the parent directory if needed.
    pub fn save(&self) -> Result<(), String> {
        let path = Self::config_path();
        if let Some(parent) = path.parent() {
            fs::create_dir_all(parent).map_err(|e| e.to_string())?;
        }
        let content = serde_json::to_string_pretty(self).map_err(|e| e.to_string())?;
        fs::write(&path, content).map_err(|e| e.to_string())?;
        Ok(())
    }
}

/// Get the user's home directory cross-platform.
fn dirs_next() -> Option<PathBuf> {
    #[cfg(target_os = "macos")]
    {
        std::env::var("HOME").ok().map(PathBuf::from)
    }
    #[cfg(target_os = "windows")]
    {
        std::env::var("USERPROFILE").ok().map(PathBuf::from)
    }
    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    {
        std::env::var("HOME").ok().map(PathBuf::from)
    }
}
