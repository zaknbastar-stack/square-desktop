use rand::distributions::Alphanumeric;
use rand::Rng;
use rusqlite::{params, Connection, OptionalExtension};
use tauri::State;

use crate::library;
use crate::lyrics;
use crate::models::{
    HistoryEntry, LikedToggleResult, LyricsCandidate, LyricsDoc, LyricsFetchResult, Playlist,
    ProviderStatus, ScanResult, SearchError, SearchHistoryEntry, SearchResults, SpotifyLibrary,
    SpotifyProfile, SpotifyStatus, Track, TranslationResult,
};
use crate::providers::{spotify, youtube};
use crate::settings::{self, AppSettings};
use crate::state::AppState;

// ---------------------------------------------------------------------------
// Settings
// ---------------------------------------------------------------------------

#[tauri::command]
pub fn get_settings(state: State<'_, AppState>) -> Result<AppSettings, String> {
    let conn = state.db()?;
    Ok(settings::load_settings(&conn))
}

#[tauri::command]
pub fn save_settings(
    state: State<'_, AppState>,
    settings: AppSettings,
) -> Result<AppSettings, String> {
    let conn = state.db()?;
    settings::save_settings(&conn, &settings)
}

// ---------------------------------------------------------------------------
// Library
// ---------------------------------------------------------------------------

#[tauri::command]
pub async fn scan_library(
    state: State<'_, AppState>,
    paths: Vec<String>,
) -> Result<ScanResult, String> {
    if paths.is_empty() {
        return Err("Choose a folder or audio files to scan.".to_string());
    }
    let app_state = state.inner().clone();
    tokio::task::spawn_blocking(move || library::scan_paths(&app_state, paths))
        .await
        .map_err(|e| format!("The library scan task failed: {e}"))?
}

#[tauri::command]
pub fn get_library_overview(
    state: State<'_, AppState>,
) -> Result<crate::models::LibraryOverview, String> {
    let conn = state.db()?;
    library::overview(&conn)
}

#[tauri::command]
pub fn remove_library_folder(state: State<'_, AppState>, path: String) -> Result<usize, String> {
    let conn = state.db()?;
    library::remove_root(&conn, &path)
}

#[tauri::command]
pub fn get_folders(state: State<'_, AppState>) -> Result<Vec<String>, String> {
    let conn = state.db()?;
    Ok(library::list_folders(&conn))
}

// ---------------------------------------------------------------------------
// History and search history
// ---------------------------------------------------------------------------

#[tauri::command]
pub fn record_play(state: State<'_, AppState>, track: Track) -> Result<(), String> {
    let conn = state.db()?;
    conn.execute(
        "INSERT INTO play_history (track_id, track_json, played_at) VALUES (?1, ?2, ?3)",
        params![track.id, track.to_json(), crate::models::now_ms()],
    )
    .map_err(|e| format!("Could not save play history: {e}"))?;
    conn.execute(
        "DELETE FROM play_history WHERE id NOT IN (SELECT id FROM play_history ORDER BY played_at DESC, id DESC LIMIT 500)",
        [],
    )
    .map_err(|e| format!("Could not trim play history: {e}"))?;
    Ok(())
}

#[tauri::command]
pub fn get_play_history(
    state: State<'_, AppState>,
    limit: Option<u32>,
) -> Result<Vec<HistoryEntry>, String> {
    let conn = state.db()?;
    let limit = limit.unwrap_or(200).clamp(1, 500) as i64;
    let mut stmt = conn
        .prepare("SELECT id, track_json, played_at FROM play_history ORDER BY played_at DESC, id DESC LIMIT ?1")
        .map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map(params![limit], |row| {
            Ok((
                row.get::<_, i64>(0)?,
                row.get::<_, String>(1)?,
                row.get::<_, i64>(2)?,
            ))
        })
        .map_err(|e| e.to_string())?;
    let mut out = Vec::new();
    for row in rows.filter_map(|r| r.ok()) {
        if let Some(track) = Track::from_json(&row.1) {
            out.push(HistoryEntry {
                id: row.0,
                track,
                played_at: row.2,
            });
        }
    }
    Ok(out)
}

#[tauri::command]
pub fn clear_play_history(state: State<'_, AppState>) -> Result<(), String> {
    let conn = state.db()?;
    conn.execute("DELETE FROM play_history", [])
        .map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
pub fn get_search_history(state: State<'_, AppState>) -> Result<Vec<SearchHistoryEntry>, String> {
    let conn = state.db()?;
    let mut stmt = conn
        .prepare("SELECT query, searched_at FROM search_history ORDER BY searched_at DESC LIMIT 20")
        .map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map([], |row| {
            Ok(SearchHistoryEntry {
                query: row.get(0)?,
                searched_at: row.get(1)?,
            })
        })
        .map_err(|e| e.to_string())?;
    Ok(rows.filter_map(|r| r.ok()).collect())
}

#[tauri::command]
pub fn add_search_history(state: State<'_, AppState>, query: String) -> Result<(), String> {
    let trimmed = query.trim();
    if trimmed.is_empty() {
        return Ok(());
    }
    let conn = state.db()?;
    conn.execute(
        "INSERT INTO search_history (query, searched_at) VALUES (?1, ?2)
         ON CONFLICT(query) DO UPDATE SET searched_at = excluded.searched_at",
        params![trimmed, crate::models::now_ms()],
    )
    .map_err(|e| e.to_string())?;
    conn.execute(
        "DELETE FROM search_history WHERE query NOT IN (SELECT query FROM search_history ORDER BY searched_at DESC LIMIT 20)",
        [],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
pub fn remove_search_history(state: State<'_, AppState>, query: String) -> Result<(), String> {
    let conn = state.db()?;
    conn.execute(
        "DELETE FROM search_history WHERE query = ?1",
        params![query],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
pub fn clear_search_history(state: State<'_, AppState>) -> Result<(), String> {
    let conn = state.db()?;
    conn.execute("DELETE FROM search_history", [])
        .map_err(|e| e.to_string())?;
    Ok(())
}

// ---------------------------------------------------------------------------
// Liked songs
// ---------------------------------------------------------------------------

#[tauri::command]
pub fn get_liked_tracks(state: State<'_, AppState>) -> Result<Vec<Track>, String> {
    let conn = state.db()?;
    let mut stmt = conn
        .prepare("SELECT track_json FROM liked_tracks ORDER BY liked_at DESC")
        .map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map([], |row| row.get::<_, String>(0))
        .map_err(|e| e.to_string())?;
    Ok(rows
        .filter_map(|r| r.ok())
        .filter_map(|j| Track::from_json(&j))
        .collect())
}

#[tauri::command]
pub async fn toggle_liked(
    state: State<'_, AppState>,
    track: Track,
    liked: bool,
) -> Result<LikedToggleResult, String> {
    let app_state = state.inner();
    {
        let conn = app_state.db()?;
        if liked {
            conn.execute(
                "INSERT INTO liked_tracks (track_id, track_json, liked_at) VALUES (?1, ?2, ?3)
                 ON CONFLICT(track_id) DO UPDATE SET track_json = excluded.track_json, liked_at = excluded.liked_at",
                params![track.id, track.to_json(), crate::models::now_ms()],
            )
            .map_err(|e| format!("Could not save liked song: {e}"))?;
        } else {
            conn.execute(
                "DELETE FROM liked_tracks WHERE track_id = ?1",
                params![track.id],
            )
            .map_err(|e| format!("Could not remove liked song: {e}"))?;
        }
    }

    let mut warning: Option<String> = None;
    if track.provider == "spotify" {
        if let Some(spotify_id) = track.spotify_id.as_deref().filter(|s| !s.is_empty()) {
            if spotify::is_connected(app_state) {
                if let Err(e) = spotify::set_track_liked(app_state, spotify_id, liked).await {
                    warning = Some(format!(
                        "Saved in Square Desktop, but Spotify could not be updated: {e}"
                    ));
                }
            }
        }
    }
    Ok(LikedToggleResult { liked, warning })
}

#[tauri::command]
pub async fn sync_spotify_liked(state: State<'_, AppState>) -> Result<usize, String> {
    spotify::sync_liked(state.inner()).await
}

// ---------------------------------------------------------------------------
// Playlists
// ---------------------------------------------------------------------------

fn find_playlist(conn: &Connection, id: &str) -> Result<Playlist, String> {
    library::list_local_playlists(conn)?
        .into_iter()
        .find(|p| p.id == id)
        .ok_or_else(|| "Playlist not found.".to_string())
}

#[tauri::command]
pub fn get_playlists(state: State<'_, AppState>) -> Result<Vec<Playlist>, String> {
    let conn = state.db()?;
    library::list_local_playlists(&conn)
}

#[tauri::command]
pub fn create_playlist(
    state: State<'_, AppState>,
    name: String,
    description: Option<String>,
) -> Result<Playlist, String> {
    let name = name.trim();
    if name.is_empty() {
        return Err("Enter a playlist name.".to_string());
    }
    let suffix: String = rand::thread_rng()
        .sample_iter(&Alphanumeric)
        .take(16)
        .map(char::from)
        .collect();
    let id = format!("playlist:{}", suffix.to_lowercase());
    let now = crate::models::now_ms();
    let description = description.unwrap_or_default().trim().to_string();
    let conn = state.db()?;
    conn.execute(
        "INSERT INTO playlists (id, name, description, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?4)",
        params![id, name, description, now],
    )
    .map_err(|e| format!("Could not create playlist: {e}"))?;
    find_playlist(&conn, &id)
}

#[tauri::command]
pub fn update_playlist(
    state: State<'_, AppState>,
    id: String,
    name: String,
    description: Option<String>,
) -> Result<Playlist, String> {
    let name = name.trim();
    if name.is_empty() {
        return Err("Enter a playlist name.".to_string());
    }
    let conn = state.db()?;
    let changed = conn
        .execute(
            "UPDATE playlists SET name = ?1, description = ?2, updated_at = ?3 WHERE id = ?4",
            params![
                name,
                description.unwrap_or_default().trim(),
                crate::models::now_ms(),
                id
            ],
        )
        .map_err(|e| format!("Could not update playlist: {e}"))?;
    if changed == 0 {
        return Err("Playlist not found.".to_string());
    }
    find_playlist(&conn, &id)
}

#[tauri::command]
pub fn delete_playlist(state: State<'_, AppState>, id: String) -> Result<(), String> {
    let mut conn = state.db()?;
    let tx = conn.transaction().map_err(|e| e.to_string())?;
    let changed = tx
        .execute("DELETE FROM playlists WHERE id = ?1", params![id])
        .map_err(|e| e.to_string())?;
    if changed == 0 {
        return Err("Playlist not found.".to_string());
    }
    tx.execute(
        "DELETE FROM playlist_tracks WHERE playlist_id = ?1",
        params![id],
    )
    .map_err(|e| e.to_string())?;
    tx.commit().map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
pub fn add_track_to_playlist(
    state: State<'_, AppState>,
    playlist_id: String,
    track: Track,
) -> Result<crate::models::CollectionDetail, String> {
    let conn = state.db()?;
    let exists: Option<i64> = conn
        .query_row(
            "SELECT 1 FROM playlists WHERE id = ?1",
            params![playlist_id],
            |r| r.get(0),
        )
        .optional()
        .map_err(|e| e.to_string())?;
    if exists.is_none() {
        return Err("Playlist not found.".to_string());
    }
    let already: Option<i64> = conn
        .query_row(
            "SELECT 1 FROM playlist_tracks WHERE playlist_id = ?1 AND track_id = ?2",
            params![playlist_id, track.id],
            |r| r.get(0),
        )
        .optional()
        .map_err(|e| e.to_string())?;
    if already.is_some() {
        return Err("This song is already in the playlist.".to_string());
    }
    let next_position: i64 = conn
        .query_row(
            "SELECT COALESCE(MAX(position), -1) + 1 FROM playlist_tracks WHERE playlist_id = ?1",
            params![playlist_id],
            |r| r.get(0),
        )
        .unwrap_or(0);
    conn.execute(
        "INSERT INTO playlist_tracks (playlist_id, track_id, track_json, position, added_at)
         VALUES (?1, ?2, ?3, ?4, ?5)",
        params![
            playlist_id,
            track.id,
            track.to_json(),
            next_position,
            crate::models::now_ms()
        ],
    )
    .map_err(|e| format!("Could not add song to playlist: {e}"))?;
    conn.execute(
        "UPDATE playlists SET updated_at = ?1 WHERE id = ?2",
        params![crate::models::now_ms(), playlist_id],
    )
    .map_err(|e| e.to_string())?;
    library::get_local_playlist(&conn, &playlist_id)
}

#[tauri::command]
pub fn remove_track_from_playlist(
    state: State<'_, AppState>,
    playlist_id: String,
    track_id: String,
) -> Result<crate::models::CollectionDetail, String> {
    let conn = state.db()?;
    let changed = conn
        .execute(
            "DELETE FROM playlist_tracks WHERE playlist_id = ?1 AND track_id = ?2",
            params![playlist_id, track_id],
        )
        .map_err(|e| e.to_string())?;
    if changed == 0 {
        return Err("Song not found in playlist.".to_string());
    }
    conn.execute(
        "UPDATE playlists SET updated_at = ?1 WHERE id = ?2",
        params![crate::models::now_ms(), playlist_id],
    )
    .map_err(|e| e.to_string())?;
    library::get_local_playlist(&conn, &playlist_id)
}

#[tauri::command]
pub fn reorder_playlist_tracks(
    state: State<'_, AppState>,
    playlist_id: String,
    track_ids: Vec<String>,
) -> Result<(), String> {
    let mut conn = state.db()?;
    let tx = conn.transaction().map_err(|e| e.to_string())?;
    let exists: Option<i64> = tx
        .query_row(
            "SELECT 1 FROM playlists WHERE id = ?1",
            params![playlist_id],
            |r| r.get(0),
        )
        .optional()
        .map_err(|e| e.to_string())?;
    if exists.is_none() {
        return Err("Playlist not found.".to_string());
    }
    let existing_ids: Vec<String> = {
        let mut stmt = tx
            .prepare("SELECT track_id FROM playlist_tracks WHERE playlist_id = ?1")
            .map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map(params![playlist_id], |r| r.get::<_, String>(0))
            .map_err(|e| e.to_string())?;
        rows.filter_map(|r| r.ok()).collect()
    };
    let mut provided = track_ids.clone();
    provided.sort();
    let mut existing_sorted = existing_ids;
    existing_sorted.sort();
    if provided != existing_sorted {
        return Err("The playlist changed. Refresh the playlist and try again.".to_string());
    }
    for (index, track_id) in track_ids.iter().enumerate() {
        tx.execute(
            "UPDATE playlist_tracks SET position = ?1 WHERE playlist_id = ?2 AND track_id = ?3",
            params![index as i64, playlist_id, track_id],
        )
        .map_err(|e| e.to_string())?;
    }
    tx.execute(
        "UPDATE playlists SET updated_at = ?1 WHERE id = ?2",
        params![crate::models::now_ms(), playlist_id],
    )
    .map_err(|e| e.to_string())?;
    tx.commit().map_err(|e| e.to_string())?;
    Ok(())
}

// ---------------------------------------------------------------------------
// Collections
// ---------------------------------------------------------------------------

#[tauri::command]
pub async fn get_collection(
    state: State<'_, AppState>,
    kind: String,
    id: String,
) -> Result<crate::models::CollectionDetail, String> {
    let app_state = state.inner();
    if let Some((yt_kind, browse_id)) = youtube::decode_youtube_collection(&id) {
        return youtube::browse(app_state, yt_kind, browse_id).await;
    }
    if id.starts_with("spotify:") {
        return match kind.as_str() {
            "album" => spotify::album_detail(app_state, &id).await,
            "artist" => spotify::artist_detail(app_state, &id).await,
            "playlist" => spotify::playlist_detail(app_state, &id).await,
            _ => Err("Unsupported Spotify collection type.".to_string()),
        };
    }
    let conn = app_state.db()?;
    let local_kind = if id.starts_with("playlist:") {
        "playlist"
    } else if id.starts_with("local-album:") {
        "album"
    } else if id.starts_with("local-artist:") {
        "artist"
    } else {
        return Err("Unsupported collection type.".to_string());
    };
    library::local_collection(&conn, local_kind, &id)
}

// ---------------------------------------------------------------------------
// Unified search
// ---------------------------------------------------------------------------

fn local_search_blocking(state: &AppState, query: &str) -> Result<SearchResults, String> {
    let conn = state.db()?;
    let needle = query.to_lowercase();
    let tracks = library::search_local_tracks(&conn, query, 50)?;
    let all_tracks = library::list_local_tracks(&conn)?;
    let albums = library::derive_albums(&all_tracks)
        .into_iter()
        .filter(|a| {
            a.title.to_lowercase().contains(&needle) || a.artist.to_lowercase().contains(&needle)
        })
        .take(10)
        .collect();
    let artists = library::derive_artists(&all_tracks)
        .into_iter()
        .filter(|a| a.name.to_lowercase().contains(&needle))
        .take(10)
        .collect();
    let playlists = library::list_local_playlists(&conn)?
        .into_iter()
        .filter(|p| p.name.to_lowercase().contains(&needle))
        .take(10)
        .collect();
    Ok(SearchResults {
        tracks,
        albums,
        artists,
        playlists,
        errors: Vec::new(),
    })
}

#[tauri::command]
pub async fn search_all(
    state: State<'_, AppState>,
    query: String,
) -> Result<SearchResults, String> {
    let app_state = state.inner();
    let query = query.trim().to_string();
    if query.is_empty() {
        return Ok(SearchResults::default());
    }
    let q_local = query.clone();
    let q_spotify = query.clone();
    let q_youtube = query.clone();
    let (local_res, spotify_res, youtube_res) = tokio::join!(
        async move { local_search_blocking(app_state, &q_local) },
        async move {
            if spotify::is_connected(app_state) {
                spotify::search(app_state, &q_spotify).await
            } else {
                Err("Spotify is not connected. Add your own Client ID in Settings to search Spotify.".to_string())
            }
        },
        youtube::search(app_state, &q_youtube),
    );

    let mut combined = SearchResults::default();
    match local_res {
        Ok(mut r) => {
            combined.tracks.append(&mut r.tracks);
            combined.albums.append(&mut r.albums);
            combined.artists.append(&mut r.artists);
            combined.playlists.append(&mut r.playlists);
        }
        Err(e) => combined.errors.push(SearchError {
            provider: "local".to_string(),
            message: e,
        }),
    }
    match spotify_res {
        Ok(mut r) => {
            combined.tracks.append(&mut r.tracks);
            combined.albums.append(&mut r.albums);
            combined.artists.append(&mut r.artists);
            combined.playlists.append(&mut r.playlists);
            combined.errors.append(&mut r.errors);
        }
        Err(e) => combined.errors.push(SearchError {
            provider: "spotify".to_string(),
            message: e,
        }),
    }
    match youtube_res {
        Ok(mut r) => {
            combined.tracks.append(&mut r.tracks);
            combined.albums.append(&mut r.albums);
            combined.artists.append(&mut r.artists);
            combined.playlists.append(&mut r.playlists);
            combined.errors.append(&mut r.errors);
        }
        Err(e) => combined.errors.push(SearchError {
            provider: "youtube".to_string(),
            message: e,
        }),
    }
    Ok(combined)
}

#[tauri::command]
pub async fn search_youtube(
    state: State<'_, AppState>,
    query: String,
) -> Result<SearchResults, String> {
    youtube::search(state.inner(), &query).await
}

// ---------------------------------------------------------------------------
// Spotify
// ---------------------------------------------------------------------------

#[tauri::command]
pub async fn get_spotify_status(state: State<'_, AppState>) -> Result<SpotifyStatus, String> {
    Ok(spotify::status(state.inner()).await)
}

#[tauri::command]
pub async fn connect_spotify(
    state: State<'_, AppState>,
    client_id: String,
) -> Result<SpotifyProfile, String> {
    spotify::connect(state.inner(), &client_id).await
}

#[tauri::command]
pub fn disconnect_spotify(state: State<'_, AppState>) -> Result<(), String> {
    spotify::clear_tokens(state.inner())
}

#[tauri::command]
pub fn get_spotify_redirect_uri() -> String {
    spotify::redirect_uri().to_string()
}

#[tauri::command]
pub async fn search_spotify(
    state: State<'_, AppState>,
    query: String,
) -> Result<SearchResults, String> {
    spotify::search(state.inner(), &query).await
}

#[tauri::command]
pub async fn get_spotify_library(state: State<'_, AppState>) -> Result<SpotifyLibrary, String> {
    spotify::library(state.inner()).await
}

#[tauri::command]
pub async fn get_provider_status(state: State<'_, AppState>) -> Result<ProviderStatus, String> {
    let app_state = state.inner();
    let spotify_status = spotify::status(app_state).await;
    let local_tracks = {
        let conn = app_state.db()?;
        conn.query_row("SELECT COUNT(*) FROM tracks", [], |r| r.get::<_, i64>(0))
            .unwrap_or(0)
            .max(0) as usize
    };
    Ok(ProviderStatus {
        spotify: spotify_status,
        youtube: "Ready".to_string(),
        local_tracks,
    })
}

// ---------------------------------------------------------------------------
// Lyrics
// ---------------------------------------------------------------------------

#[tauri::command]
pub async fn get_lyrics(
    state: State<'_, AppState>,
    track: Track,
    force: bool,
) -> Result<LyricsFetchResult, String> {
    Ok(lyrics::fetch_lyrics(state.inner(), &track, force).await)
}

#[tauri::command]
pub async fn search_lyrics_manual(
    state: State<'_, AppState>,
    track: Track,
    query: Option<String>,
) -> Result<Vec<LyricsCandidate>, String> {
    lyrics::manual_search(state.inner(), &track, query).await
}

#[tauri::command]
pub async fn get_lyrics_candidate(
    state: State<'_, AppState>,
    candidate_id: String,
) -> Result<LyricsDoc, String> {
    lyrics::fetch_candidate(state.inner(), &candidate_id).await
}

#[tauri::command]
pub fn save_lyrics_override(
    state: State<'_, AppState>,
    track_key: String,
    doc: LyricsDoc,
) -> Result<LyricsDoc, String> {
    if track_key.trim().is_empty() {
        return Err("Missing track key.".to_string());
    }
    lyrics::save_override(state.inner(), &track_key, doc)
}

#[tauri::command]
pub fn reset_lyrics_override(state: State<'_, AppState>, track_key: String) -> Result<(), String> {
    lyrics::reset_override(state.inner(), &track_key)
}

#[tauri::command]
pub fn import_lyrics_file(path: String) -> Result<LyricsDoc, String> {
    lyrics::parse_lyrics_file(&path)
}

#[tauri::command]
pub fn export_lyrics_file(path: String, doc: LyricsDoc) -> Result<String, String> {
    lyrics::export_lyrics_file(&path, &doc)
}

#[tauri::command]
pub async fn translate_lyrics(
    state: State<'_, AppState>,
    track_key: String,
    lines: Vec<String>,
    lang: String,
    force: bool,
) -> Result<TranslationResult, String> {
    lyrics::translate_lyrics(state.inner(), &track_key, lines, &lang, force).await
}
