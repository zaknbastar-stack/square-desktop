use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::{Path, PathBuf};

use rusqlite::{params, Connection, OptionalExtension};
use sha2::{Digest, Sha256};
use walkdir::WalkDir;

use crate::db;
use crate::lrc;
use crate::models::{
    now_ms, Album, Artist, CollectionDetail, LibraryOverview, Playlist, ScanResult, Track,
};
use crate::state::AppState;

pub const AUDIO_EXTENSIONS: &[&str] = &[
    "mp3", "flac", "m4a", "mp4", "aac", "ogg", "opus", "wav", "webm",
];

pub fn hash_short(input: &str, hex_len: usize) -> String {
    let mut hasher = Sha256::new();
    hasher.update(input.as_bytes());
    let full = format!("{:x}", hasher.finalize());
    full.chars().take(hex_len).collect()
}

pub fn normalize_path(path: &Path) -> String {
    let raw = path.to_string_lossy().to_string();
    if let Some(rest) = raw.strip_prefix(r"\\?\UNC\") {
        format!(r"\\{rest}")
    } else if let Some(rest) = raw.strip_prefix(r"\\?\") {
        rest.to_string()
    } else {
        raw
    }
}

pub fn canonical_path(path: &Path) -> PathBuf {
    fs::canonicalize(path).unwrap_or_else(|_| path.to_path_buf())
}

fn clean_text(value: Option<std::borrow::Cow<'_, str>>) -> Option<String> {
    value
        .map(|v| v.trim().to_string())
        .filter(|v| !v.is_empty())
}

fn is_audio_file(path: &Path) -> bool {
    path.extension()
        .and_then(|e| e.to_str())
        .map(|e| AUDIO_EXTENSIONS.contains(&e.to_ascii_lowercase().as_str()))
        .unwrap_or(false)
}

fn picture_extension(mime: Option<&lofty::picture::MimeType>) -> &'static str {
    match mime.map(|m| m.as_str().to_ascii_lowercase()) {
        Some(m) if m.contains("png") => "png",
        Some(m) if m.contains("gif") => "gif",
        Some(m) if m.contains("bmp") => "bmp",
        Some(m) if m.contains("webp") => "webp",
        _ => "jpg",
    }
}

/// Reads tags from one audio file. Returns the track, an optional embedded
/// lyrics string, and whether the file had unreadable/missing tags.
fn read_track(
    path: &Path,
    canonical: &Path,
    folder: &str,
    data_dir: &Path,
) -> (Track, Option<String>, Option<String>) {
    use lofty::file::{AudioFile, TaggedFileExt};
    use lofty::prelude::{Accessor, ItemKey};
    use lofty::probe::Probe;

    let path_string = normalize_path(canonical);
    let id = format!(
        "local:{}",
        hash_short(&path_string.to_ascii_lowercase(), 32)
    );
    let file_name = path
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or("Unknown track")
        .to_string();
    let mut track = Track::empty();
    track.id = id;
    track.provider = "local".to_string();
    track.title = file_name.clone();
    track.artist = "Unknown Artist".to_string();
    track.album = "Unknown Album".to_string();
    track.local_path = Some(path_string);
    track.added_at = Some(now_ms());

    let mut embedded_lyrics: Option<String> = None;
    let mut warning: Option<String> = None;

    match Probe::open(path).and_then(|probe| probe.read()) {
        Ok(tagged) => {
            let duration_ms = tagged.properties().duration().as_millis() as i64;
            track.duration_ms = duration_ms.max(0);
            let tag = tagged.primary_tag().or_else(|| tagged.first_tag());
            if let Some(tag) = tag {
                if let Some(title) =
                    clean_text(tag.title().map(|v| std::borrow::Cow::Owned(v.to_string())))
                {
                    track.title = title;
                }
                if let Some(artist) =
                    clean_text(tag.artist().map(|v| std::borrow::Cow::Owned(v.to_string())))
                {
                    track.artist = artist;
                } else if let Some(album_artist) = clean_text(
                    tag.get_string(&ItemKey::AlbumArtist)
                        .map(|v| std::borrow::Cow::Borrowed(v)),
                ) {
                    track.artist = album_artist;
                }
                if let Some(album) =
                    clean_text(tag.album().map(|v| std::borrow::Cow::Owned(v.to_string())))
                {
                    track.album = album;
                }
                track.track_no = tag.track();
                track.year = tag.year().map(|y| y.to_string());
                track.artist_id = Some(format!(
                    "local-artist:{}",
                    hash_short(&track.artist.to_ascii_lowercase(), 20)
                ));
                embedded_lyrics = tag
                    .get_string(&ItemKey::Lyrics)
                    .map(|s| s.trim().to_string())
                    .filter(|s| !s.is_empty());
                if let Some(picture) = tag.pictures().first() {
                    let data = picture.data();
                    if !data.is_empty() {
                        let ext = picture_extension(picture.mime_type());
                        let art_dir = data_dir.join("artwork");
                        let _ = fs::create_dir_all(&art_dir);
                        let art_path = art_dir.join(format!(
                            "{}.{}",
                            hash_short(&format!("{}:{}", path_string, data.len()), 24),
                            ext
                        ));
                        if !art_path.exists() {
                            let _ = fs::write(&art_path, data);
                        }
                        if art_path.exists() {
                            track.artwork_path = Some(normalize_path(&art_path));
                        }
                    }
                }
            }
        }
        Err(e) => {
            warning = Some(format!(
                "{file_name}: tags could not be read ({e}); the file was added with its file name."
            ));
        }
    }

    track.album_id = Some(format!(
        "local-album:{}",
        hash_short(
            &format!(
                "{}|{}",
                track.album.to_ascii_lowercase(),
                track.artist.to_ascii_lowercase()
            ),
            20
        )
    ));
    if track.artist_id.is_none() {
        track.artist_id = Some(format!(
            "local-artist:{}",
            hash_short(&track.artist.to_ascii_lowercase(), 20)
        ));
    }
    let _ = folder;
    (track, embedded_lyrics, warning)
}

fn save_local_track(
    conn: &Connection,
    track: &Track,
    path: &str,
    folder: &str,
    mtime: i64,
    existing_added_at: Option<i64>,
) -> rusqlite::Result<()> {
    let added_at = existing_added_at.unwrap_or_else(now_ms);
    conn.execute(
        "INSERT INTO tracks (id, path, folder, title, artist, album, album_id, artist_id, duration_ms,
                             artwork_path, year, track_no, disc_no, genre, added_at, updated_at, mtime)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, NULL, NULL, ?13, ?14, ?15)
         ON CONFLICT(path) DO UPDATE SET
            id = excluded.id, folder = excluded.folder, title = excluded.title, artist = excluded.artist,
            album = excluded.album, album_id = excluded.album_id, artist_id = excluded.artist_id,
            duration_ms = excluded.duration_ms, artwork_path = excluded.artwork_path,
            year = excluded.year, track_no = excluded.track_no, updated_at = excluded.updated_at,
            mtime = excluded.mtime",
        params![
            track.id,
            path,
            folder,
            track.title,
            track.artist,
            track.album,
            track.album_id,
            track.artist_id,
            track.duration_ms,
            track.artwork_path,
            track.year,
            track.track_no,
            added_at,
            now_ms(),
            mtime
        ],
    )?;
    Ok(())
}

fn save_embedded_lyrics(conn: &Connection, track_id: &str, raw: &str) -> rusqlite::Result<()> {
    let has_override: Option<String> = conn
        .query_row(
            "SELECT doc_json FROM lyrics_overrides WHERE track_key = ?1",
            params![track_id],
            |r| r.get(0),
        )
        .optional()?;
    if has_override.is_some() {
        return Ok(());
    }
    let doc = lrc::parse_lrc(raw, "Embedded tags", "Embedded lyrics tag", "embedded");
    if doc.lines.is_empty() {
        return Ok(());
    }
    let json = serde_json::to_string(&doc).unwrap_or_default();
    conn.execute(
        "INSERT INTO lyrics_cache (track_key, doc_json, synced, source, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?5)
         ON CONFLICT(track_key) DO UPDATE SET doc_json = excluded.doc_json, synced = excluded.synced,
            source = excluded.source, updated_at = excluded.updated_at",
        params![track_id, json, if doc.synced { 1 } else { 0 }, doc.source, now_ms()],
    )?;
    Ok(())
}

pub fn delete_local_track(conn: &Connection, id: &str) -> rusqlite::Result<usize> {
    conn.execute("DELETE FROM liked_tracks WHERE track_id = ?1", params![id])?;
    conn.execute(
        "DELETE FROM playlist_tracks WHERE track_id = ?1",
        params![id],
    )?;
    conn.execute("DELETE FROM lyrics_cache WHERE track_key = ?1", params![id])?;
    conn.execute(
        "DELETE FROM lyrics_overrides WHERE track_key = ?1",
        params![id],
    )?;
    conn.execute("DELETE FROM translations WHERE track_key = ?1", params![id])?;
    conn.execute("DELETE FROM tracks WHERE id = ?1", params![id])
}

/// Scans the given files and folders synchronously and updates the database.
/// Intended to run inside a blocking task.
pub fn scan_paths(state: &AppState, paths: Vec<String>) -> Result<ScanResult, String> {
    let mut conn = state.db()?;
    let mut result = ScanResult::default();
    let mut errors: Vec<String> = Vec::new();
    let mut last_scan_roots: Vec<String> = Vec::new();

    for raw_input in paths {
        let input = PathBuf::from(&raw_input);
        if !input.exists() {
            // If this location was indexed before and has disappeared, remove its
            // stale entries instead of keeping dead tracks forever.
            let normalized_input = normalize_path(&input);
            let stored: Option<String> = conn
                .query_row(
                    "SELECT path FROM folders WHERE path = ?1 OR path = ?2 LIMIT 1",
                    params![raw_input, normalized_input],
                    |row| row.get(0),
                )
                .optional()
                .map_err(|e| e.to_string())?;
            if let Some(stored) = stored {
                let removed = remove_root(&conn, &stored).unwrap_or(0);
                result.removed += removed;
                errors.push(format!(
                    "Path no longer exists and was removed from the library: {raw_input}"
                ));
            } else {
                errors.push(format!("Path not found: {raw_input}"));
            }
            continue;
        }
        let canonical_input = canonical_path(&input);
        let root_folder = normalize_path(&canonical_input);
        let is_dir = canonical_input.is_dir();
        if !is_dir && !is_audio_file(&canonical_input) {
            errors.push(format!("Not a supported audio file: {raw_input}"));
            continue;
        }
        let kind = if is_dir { "dir" } else { "file" };

        let mut candidates: Vec<PathBuf> = Vec::new();
        if is_dir {
            for entry in WalkDir::new(&canonical_input).follow_links(false) {
                match entry {
                    Ok(entry) => {
                        if entry.file_type().is_file() && is_audio_file(entry.path()) {
                            candidates.push(entry.path().to_path_buf());
                        }
                    }
                    Err(err) => {
                        if errors.len() < 50 {
                            errors.push(format!(
                                "Could not read part of {}: {err}",
                                normalize_path(&canonical_input)
                            ));
                        }
                    }
                }
            }
        } else {
            candidates.push(canonical_input.clone());
        }

        conn.execute(
            "INSERT INTO folders (path, kind, added_at) VALUES (?1, ?2, ?3)
             ON CONFLICT(path) DO NOTHING",
            params![root_folder, kind, now_ms()],
        )
        .map_err(|e| e.to_string())?;
        last_scan_roots.push(root_folder.clone());

        for file in candidates {
            result.total += 1;
            let meta = match fs::metadata(&file) {
                Ok(m) => m,
                Err(e) => {
                    errors.push(format!("{}: {e}", normalize_path(&file)));
                    continue;
                }
            };
            let mtime = meta
                .modified()
                .ok()
                .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
                .map(|d| d.as_secs() as i64)
                .unwrap_or(0);
            let file_string = normalize_path(&file);
            let existing: Option<(String, i64, i64, Option<String>, String)> = conn
                .query_row(
                    "SELECT id, mtime, added_at, artwork_path, folder FROM tracks WHERE path = ?1",
                    params![file_string],
                    |row| {
                        Ok((
                            row.get(0)?,
                            row.get(1)?,
                            row.get(2)?,
                            row.get(3)?,
                            row.get(4)?,
                        ))
                    },
                )
                .optional()
                .map_err(|e| e.to_string())?;

            let expected_id = format!(
                "local:{}",
                hash_short(&file_string.to_ascii_lowercase(), 32)
            );
            if let Some((
                ref existing_id,
                existing_mtime,
                _,
                existing_artwork,
                ref existing_folder,
            )) = existing
            {
                let artwork_ok = existing_artwork
                    .as_deref()
                    .map(|p| Path::new(p).exists())
                    .unwrap_or(true);
                if existing_mtime == mtime
                    && existing_id == &expected_id
                    && existing_folder == &root_folder
                    && artwork_ok
                {
                    result.skipped += 1;
                    continue;
                }
            }

            let (track, embedded, warning) =
                read_track(&file, &file, &root_folder, &state.data_dir);
            if let Some(w) = warning {
                if errors.len() < 50 {
                    errors.push(w);
                }
            }
            let existing_added_at = existing.as_ref().map(|(_, _, added, _, _)| *added);
            match save_local_track(
                &conn,
                &track,
                &file_string,
                &root_folder,
                mtime,
                existing_added_at,
            ) {
                Ok(_) => {
                    if let Some(raw_lyrics) = embedded {
                        let _ = save_embedded_lyrics(&conn, &track.id, &raw_lyrics);
                    }
                    if existing.is_some() {
                        result.updated += 1;
                    } else {
                        result.added += 1;
                    }
                }
                Err(e) => errors.push(format!("{}: {e}", normalize_path(&file))),
            }
        }
    }

    // Remove tracks that belong to a rescanned root when their file has
    // disappeared or is no longer supported. Files that still exist are kept
    // even if this scan could not read them, so a temporary read error never
    // deletes a user's library entries.
    for root in &last_scan_roots {
        let rows: Vec<(String, String)> = {
            let mut stmt = conn
                .prepare("SELECT id, path FROM tracks WHERE folder = ?1")
                .map_err(|e| e.to_string())?;
            let mapped = stmt
                .query_map(params![root], |row| {
                    Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?))
                })
                .map_err(|e| e.to_string())?;
            mapped.filter_map(|r| r.ok()).collect()
        };
        for (id, path) in rows {
            let file_path = Path::new(&path);
            if !file_path.exists() || !is_audio_file(file_path) {
                if delete_local_track(&conn, &id).unwrap_or(0) > 0 {
                    result.removed += 1;
                }
            }
        }
    }

    if errors.len() > 50 {
        errors.truncate(50);
        errors.push("More errors were omitted.".to_string());
    }
    result.errors = errors;
    let _ = &mut conn;
    Ok(result)
}

pub fn remove_root(conn: &Connection, root: &str) -> Result<usize, String> {
    let rows: Vec<String> = {
        let mut stmt = conn
            .prepare("SELECT id FROM tracks WHERE folder = ?1")
            .map_err(|e| e.to_string())?;
        let mapped = stmt
            .query_map(params![root], |r| r.get::<_, String>(0))
            .map_err(|e| e.to_string())?;
        mapped.filter_map(|r| r.ok()).collect()
    };
    let mut removed = 0;
    for id in rows {
        removed += delete_local_track(conn, &id).unwrap_or(0);
    }
    conn.execute("DELETE FROM folders WHERE path = ?1", params![root])
        .map_err(|e| e.to_string())?;
    Ok(removed)
}

// ---------------------------------------------------------------------------
// Reading local tracks
// ---------------------------------------------------------------------------

fn row_to_track(row: &rusqlite::Row<'_>) -> rusqlite::Result<Track> {
    let id: String = row.get(0)?;
    let path: String = row.get(1)?;
    let title: String = row.get(2)?;
    let artist: String = row.get(3)?;
    let album: String = row.get(4)?;
    let album_id: Option<String> = row.get(5)?;
    let artist_id: Option<String> = row.get(6)?;
    let duration_ms: i64 = row.get(7)?;
    let artwork_path: Option<String> = row.get(8)?;
    let year: Option<String> = row.get(9)?;
    let track_no: Option<u32> = row.get::<_, Option<i64>>(10)?.map(|v| v as u32);
    let added_at: i64 = row.get(11)?;
    Ok(Track {
        id,
        provider: "local".to_string(),
        title,
        artist,
        album,
        album_id,
        artist_id,
        duration_ms,
        artwork_url: None,
        artwork_path,
        local_path: Some(path),
        spotify_id: None,
        youtube_id: None,
        preview_url: None,
        external_url: None,
        explicit: false,
        year,
        track_no,
        added_at: Some(added_at),
    })
}

const TRACK_COLUMNS: &str =
    "id, path, title, artist, album, album_id, artist_id, duration_ms, artwork_path, year, track_no, added_at";

pub fn list_local_tracks(conn: &Connection) -> Result<Vec<Track>, String> {
    let mut stmt = conn
        .prepare(&format!(
            "SELECT {TRACK_COLUMNS} FROM tracks ORDER BY artist COLLATE NOCASE, album COLLATE NOCASE, track_no, title COLLATE NOCASE"
        ))
        .map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map([], row_to_track)
        .map_err(|e| e.to_string())?;
    Ok(rows.filter_map(|r| r.ok()).collect())
}

fn list_recently_added(conn: &Connection, limit: usize) -> Result<Vec<Track>, String> {
    let mut stmt = conn
        .prepare(&format!(
            "SELECT {TRACK_COLUMNS} FROM tracks ORDER BY added_at DESC, title COLLATE NOCASE LIMIT ?1"
        ))
        .map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map(params![limit as i64], row_to_track)
        .map_err(|e| e.to_string())?;
    Ok(rows.filter_map(|r| r.ok()).collect())
}

pub fn local_album_tracks(conn: &Connection, album_id: &str) -> Result<Vec<Track>, String> {
    let mut stmt = conn
        .prepare(&format!(
            "SELECT {TRACK_COLUMNS} FROM tracks WHERE album_id = ?1 ORDER BY track_no, title COLLATE NOCASE"
        ))
        .map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map(params![album_id], row_to_track)
        .map_err(|e| e.to_string())?;
    Ok(rows.filter_map(|r| r.ok()).collect())
}

pub fn local_artist_tracks(conn: &Connection, artist_id: &str) -> Result<Vec<Track>, String> {
    let mut stmt = conn
        .prepare(&format!(
            "SELECT {TRACK_COLUMNS} FROM tracks WHERE artist_id = ?1 ORDER BY album COLLATE NOCASE, track_no, title COLLATE NOCASE"
        ))
        .map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map(params![artist_id], row_to_track)
        .map_err(|e| e.to_string())?;
    Ok(rows.filter_map(|r| r.ok()).collect())
}

pub fn search_local_tracks(
    conn: &Connection,
    query: &str,
    limit: usize,
) -> Result<Vec<Track>, String> {
    let escaped = query
        .replace('\\', "\\\\")
        .replace('%', "\\%")
        .replace('_', "\\_");
    let pattern = format!("%{escaped}%");
    let mut stmt = conn
        .prepare(&format!(
            "SELECT {TRACK_COLUMNS} FROM tracks
             WHERE title LIKE ?1 ESCAPE '\\' OR artist LIKE ?1 ESCAPE '\\' OR album LIKE ?1 ESCAPE '\\'
             ORDER BY CASE WHEN title LIKE ?1 ESCAPE '\\' THEN 0 ELSE 1 END, title COLLATE NOCASE
             LIMIT ?2"
        ))
        .map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map(params![pattern, limit as i64], row_to_track)
        .map_err(|e| e.to_string())?;
    Ok(rows.filter_map(|r| r.ok()).collect())
}

pub fn derive_albums(tracks: &[Track]) -> Vec<Album> {
    let mut map: HashMap<String, Album> = HashMap::new();
    for track in tracks {
        let Some(album_id) = track.album_id.clone() else {
            continue;
        };
        let entry = map.entry(album_id.clone()).or_insert_with(|| Album {
            id: album_id,
            provider: "local".to_string(),
            title: track.album.clone(),
            artist: track.artist.clone(),
            artist_id: track.artist_id.clone(),
            artwork_url: None,
            artwork_path: None,
            year: track.year.clone(),
            track_count: 0,
            external_url: None,
            added_at: track.added_at,
        });
        entry.track_count += 1;
        if entry.artwork_path.is_none() {
            entry.artwork_path = track.artwork_path.clone();
        }
        if entry.year.is_none() {
            entry.year = track.year.clone();
        }
        if let (Some(existing), Some(candidate)) = (entry.added_at, track.added_at) {
            entry.added_at = Some(existing.max(candidate));
        }
    }
    let mut albums: Vec<Album> = map.into_values().collect();
    albums.sort_by(|a, b| {
        b.added_at
            .unwrap_or(0)
            .cmp(&a.added_at.unwrap_or(0))
            .then_with(|| {
                a.title
                    .to_ascii_lowercase()
                    .cmp(&b.title.to_ascii_lowercase())
            })
    });
    albums
}

pub fn derive_artists(tracks: &[Track]) -> Vec<Artist> {
    let mut map: HashMap<String, (Artist, u32)> = HashMap::new();
    for track in tracks {
        let Some(artist_id) = track.artist_id.clone() else {
            continue;
        };
        let entry = map.entry(artist_id.clone()).or_insert_with(|| {
            (
                Artist {
                    id: artist_id,
                    provider: "local".to_string(),
                    name: track.artist.clone(),
                    subtitle: None,
                    artwork_url: None,
                    artwork_path: None,
                    external_url: None,
                },
                0,
            )
        });
        entry.1 += 1;
        if entry.0.artwork_path.is_none() {
            entry.0.artwork_path = track.artwork_path.clone();
        }
    }
    let mut artists: Vec<Artist> = map
        .into_values()
        .map(|(mut artist, count)| {
            artist.subtitle = Some(format!(
                "{count} {}",
                if count == 1 { "song" } else { "songs" }
            ));
            artist
        })
        .collect();
    artists.sort_by(|a, b| {
        a.name
            .to_ascii_lowercase()
            .cmp(&b.name.to_ascii_lowercase())
    });
    artists
}

pub fn list_local_playlists(conn: &Connection) -> Result<Vec<Playlist>, String> {
    let mut stmt = conn
        .prepare(
            "SELECT p.id, p.name, p.description, p.updated_at,
                    (SELECT COUNT(*) FROM playlist_tracks pt WHERE pt.playlist_id = p.id)
             FROM playlists p ORDER BY p.updated_at DESC",
        )
        .map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map([], |row| {
            Ok((
                row.get::<_, String>(0)?,
                row.get::<_, String>(1)?,
                row.get::<_, String>(2)?,
                row.get::<_, i64>(3)?,
                row.get::<_, i64>(4)?,
            ))
        })
        .map_err(|e| e.to_string())?;
    let mut playlists = Vec::new();
    for row in rows.filter_map(|r| r.ok()) {
        let (id, name, description, updated_at, count) = row;
        let first_track_json: Option<String> = conn
            .query_row(
                "SELECT track_json FROM playlist_tracks WHERE playlist_id = ?1 ORDER BY position LIMIT 1",
                params![id],
                |r| r.get(0),
            )
            .optional()
            .ok()
            .flatten();
        let first_track = first_track_json.and_then(|j| Track::from_json(&j));
        let description = if description.trim().is_empty() {
            None
        } else {
            Some(description)
        };
        playlists.push(Playlist {
            id,
            provider: "local".to_string(),
            name,
            description,
            owner: Some("You".to_string()),
            track_count: count.max(0) as u32,
            artwork_url: first_track.as_ref().and_then(|t| t.artwork_url.clone()),
            artwork_path: first_track.as_ref().and_then(|t| t.artwork_path.clone()),
            external_url: None,
            updated_at: Some(updated_at),
        });
    }
    Ok(playlists)
}

pub fn get_local_playlist(
    conn: &Connection,
    playlist_id: &str,
) -> Result<CollectionDetail, String> {
    let (name, description): (String, String) = conn
        .query_row(
            "SELECT name, description FROM playlists WHERE id = ?1",
            params![playlist_id],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .optional()
        .map_err(|e| e.to_string())?
        .ok_or_else(|| "Playlist not found.".to_string())?;
    let mut stmt = conn
        .prepare("SELECT track_json FROM playlist_tracks WHERE playlist_id = ?1 ORDER BY position, added_at")
        .map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map(params![playlist_id], |r| r.get::<_, String>(0))
        .map_err(|e| e.to_string())?;
    let tracks: Vec<Track> = rows
        .filter_map(|r| r.ok())
        .filter_map(|j| Track::from_json(&j))
        .collect();
    let artwork_url = tracks.iter().find_map(|t| t.artwork_url.clone());
    let artwork_path = tracks.iter().find_map(|t| t.artwork_path.clone());
    let description = if description.trim().is_empty() {
        None
    } else {
        Some(description)
    };
    Ok(CollectionDetail {
        id: playlist_id.to_string(),
        kind: "playlist".to_string(),
        provider: "local".to_string(),
        title: name,
        subtitle: Some(format!(
            "Playlist · You · {} {}",
            tracks.len(),
            if tracks.len() == 1 { "song" } else { "songs" }
        )),
        description,
        artwork_url,
        artwork_path,
        tracks,
        albums: Vec::new(),
        external_url: None,
        notice: None,
        editable: true,
    })
}

pub fn local_collection(
    conn: &Connection,
    kind: &str,
    id: &str,
) -> Result<CollectionDetail, String> {
    if kind == "playlist" {
        return get_local_playlist(conn, id);
    }
    let all_tracks = list_local_tracks(conn)?;
    match kind {
        "album" => {
            let tracks: Vec<Track> = all_tracks
                .into_iter()
                .filter(|t| t.album_id.as_deref() == Some(id))
                .collect();
            if tracks.is_empty() {
                return Err("Album not found in your local library.".to_string());
            }
            let albums = derive_albums(&tracks);
            let album = albums
                .into_iter()
                .next()
                .ok_or_else(|| "Album not found.".to_string())?;
            let subtitle = format!(
                "Album · {} · {} · {} {}",
                album.artist,
                album
                    .year
                    .clone()
                    .unwrap_or_else(|| "Unknown year".to_string()),
                tracks.len(),
                if tracks.len() == 1 { "song" } else { "songs" }
            );
            Ok(CollectionDetail {
                id: album.id.clone(),
                kind: "album".to_string(),
                provider: "local".to_string(),
                title: album.title,
                subtitle: Some(subtitle),
                description: None,
                artwork_url: None,
                artwork_path: album.artwork_path,
                external_url: None,
                tracks,
                albums: Vec::new(),
                notice: None,
                editable: false,
            })
        }
        "artist" => {
            let tracks: Vec<Track> = all_tracks
                .iter()
                .filter(|t| t.artist_id.as_deref() == Some(id))
                .cloned()
                .collect();
            if tracks.is_empty() {
                return Err("Artist not found in your local library.".to_string());
            }
            let artist = derive_artists(&tracks)
                .into_iter()
                .next()
                .ok_or_else(|| "Artist not found.".to_string())?;
            let albums = derive_albums(&tracks);
            let subtitle = format!(
                "Artist · {} {} in your library",
                tracks.len(),
                if tracks.len() == 1 { "song" } else { "songs" }
            );
            Ok(CollectionDetail {
                id: artist.id.clone(),
                kind: "artist".to_string(),
                provider: "local".to_string(),
                title: artist.name,
                subtitle: Some(subtitle),
                description: None,
                artwork_url: None,
                artwork_path: artist.artwork_path,
                external_url: None,
                tracks,
                albums,
                notice: None,
                editable: false,
            })
        }
        _ => Err("Unknown collection kind.".to_string()),
    }
}

pub fn likes_count(conn: &Connection) -> usize {
    conn.query_row("SELECT COUNT(*) FROM liked_tracks", [], |r| {
        r.get::<_, i64>(0)
    })
    .unwrap_or(0)
    .max(0) as usize
}

pub fn history_count(conn: &Connection) -> usize {
    conn.query_row("SELECT COUNT(*) FROM play_history", [], |r| {
        r.get::<_, i64>(0)
    })
    .unwrap_or(0)
    .max(0) as usize
}

pub fn list_folders(conn: &Connection) -> Vec<String> {
    let mut stmt = match conn.prepare("SELECT path FROM folders ORDER BY added_at") {
        Ok(s) => s,
        Err(_) => return Vec::new(),
    };
    let rows = stmt.query_map([], |r| r.get::<_, String>(0));
    match rows {
        Ok(rows) => rows.filter_map(|r| r.ok()).collect(),
        Err(_) => Vec::new(),
    }
}

pub fn overview(conn: &Connection) -> Result<LibraryOverview, String> {
    let all_tracks = list_local_tracks(conn)?;
    let recently_added = list_recently_added(conn, 24)?;
    let albums = derive_albums(&all_tracks);
    let artists = derive_artists(&all_tracks);
    let playlists = list_local_playlists(conn)?;
    Ok(LibraryOverview {
        tracks: recently_added,
        albums,
        artists,
        playlists,
        folders: list_folders(conn),
        liked_count: likes_count(conn),
        history_count: history_count(conn),
    })
}
