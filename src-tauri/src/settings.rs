use rusqlite::Connection;
use serde::{Deserialize, Serialize};

/// Reads persisted preferences. Missing, corrupt or out-of-range values fall
/// back to safe defaults.
pub fn load_settings(conn: &Connection) -> AppSettings {
    crate::db::get_setting(conn, "app_settings")
        .and_then(|raw| serde_json::from_str::<AppSettings>(&raw).ok())
        .unwrap_or_default()
        .sanitized()
}

pub fn save_settings(conn: &Connection, settings: &AppSettings) -> Result<AppSettings, String> {
    let clean = settings.clone().sanitized();
    let raw =
        serde_json::to_string(&clean).map_err(|e| format!("Could not serialize settings: {e}"))?;
    crate::db::set_setting(conn, "app_settings", &raw)
        .map_err(|e| format!("Could not save settings: {e}"))?;
    Ok(clean)
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct AppSettings {
    pub spotify_client_id: String,
    pub translation_language: String,
    pub auto_translate: bool,
    pub show_translation: bool,
    pub lyrics_font_size: f64,
    pub lyrics_line_spacing: f64,
    pub lyrics_translation_size: f64,
    pub lyrics_align: String,
    pub lyrics_font_family: String,
    pub lyrics_auto_scroll: bool,
    pub lyrics_auto_fetch: bool,
    pub word_highlight: bool,
    pub volume: f64,
    pub muted: bool,
    pub right_panel_open: bool,
}

impl Default for AppSettings {
    fn default() -> Self {
        Self {
            spotify_client_id: String::new(),
            translation_language: "en".to_string(),
            auto_translate: false,
            show_translation: true,
            lyrics_font_size: 24.0,
            lyrics_line_spacing: 1.45,
            lyrics_translation_size: 16.0,
            lyrics_align: "left".to_string(),
            lyrics_font_family: "sans".to_string(),
            lyrics_auto_scroll: true,
            lyrics_auto_fetch: true,
            word_highlight: true,
            volume: 0.8,
            muted: false,
            right_panel_open: true,
        }
    }
}

impl AppSettings {
    pub fn sanitized(mut self) -> Self {
        self.spotify_client_id = self.spotify_client_id.trim().to_string();
        self.translation_language = sanitize_language(&self.translation_language);
        self.lyrics_font_size = self.lyrics_font_size.clamp(14.0, 56.0);
        self.lyrics_line_spacing = self.lyrics_line_spacing.clamp(1.1, 2.4);
        self.lyrics_translation_size = self.lyrics_translation_size.clamp(12.0, 30.0);
        if self.lyrics_align != "center" {
            self.lyrics_align = "left".to_string();
        }
        if self.lyrics_font_family != "serif" {
            self.lyrics_font_family = "sans".to_string();
        }
        self.volume = self.volume.clamp(0.0, 1.0);
        let _ = &self.spotify_client_id;
        self
    }
}

pub const TRANSLATION_LANGUAGES: &[(&str, &str)] = &[
    ("en", "English"),
    ("es", "Spanish"),
    ("fr", "French"),
    ("de", "German"),
    ("it", "Italian"),
    ("pt", "Portuguese"),
    ("nl", "Dutch"),
    ("pl", "Polish"),
    ("sv", "Swedish"),
    ("tr", "Turkish"),
    ("ru", "Russian"),
    ("uk", "Ukrainian"),
    ("ar", "Arabic"),
    ("hi", "Hindi"),
    ("ja", "Japanese"),
    ("ko", "Korean"),
    ("zh-CN", "Chinese (Simplified)"),
    ("zh-TW", "Chinese (Traditional)"),
    ("vi", "Vietnamese"),
    ("id", "Indonesian"),
];

pub fn sanitize_language(lang: &str) -> String {
    let candidate = lang.trim();
    if TRANSLATION_LANGUAGES
        .iter()
        .any(|(code, _)| *code == candidate)
    {
        candidate.to_string()
    } else {
        "en".to_string()
    }
}
