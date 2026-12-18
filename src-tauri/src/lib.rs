mod commands;
mod db;
mod library;
mod lrc;
mod lyrics;
mod media_keys;
mod models;
mod providers;
mod settings;
mod state;

use state::AppState;
use tauri::Manager;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .setup(|app| {
            let data_dir = app.path().app_data_dir().map_err(|e| {
                std::io::Error::new(
                    std::io::ErrorKind::Other,
                    format!("Could not resolve app data folder: {e}"),
                )
            })?;
            let state = AppState::new(data_dir)
                .map_err(|e| std::io::Error::new(std::io::ErrorKind::Other, e))?;
            app.manage(state);
            media_keys::spawn_media_key_listener(app.handle().clone());
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::get_settings,
            commands::save_settings,
            commands::scan_library,
            commands::get_library_overview,
            commands::remove_library_folder,
            commands::get_folders,
            commands::record_play,
            commands::get_play_history,
            commands::clear_play_history,
            commands::get_search_history,
            commands::add_search_history,
            commands::remove_search_history,
            commands::clear_search_history,
            commands::get_liked_tracks,
            commands::toggle_liked,
            commands::sync_spotify_liked,
            commands::get_playlists,
            commands::create_playlist,
            commands::update_playlist,
            commands::delete_playlist,
            commands::add_track_to_playlist,
            commands::remove_track_from_playlist,
            commands::reorder_playlist_tracks,
            commands::get_collection,
            commands::search_all,
            commands::search_youtube,
            commands::get_spotify_status,
            commands::connect_spotify,
            commands::disconnect_spotify,
            commands::get_spotify_redirect_uri,
            commands::search_spotify,
            commands::get_spotify_library,
            commands::get_provider_status,
            commands::get_lyrics,
            commands::search_lyrics_manual,
            commands::get_lyrics_candidate,
            commands::save_lyrics_override,
            commands::reset_lyrics_override,
            commands::import_lyrics_file,
            commands::export_lyrics_file,
            commands::translate_lyrics,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Square Desktop");
}
