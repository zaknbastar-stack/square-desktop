//! Lyrics chain, caching, overrides, manual search, translation, import/export.
//!
//! Order of precedence:
//!   1. user overrides (edits, imports, manual matches)
//!   2. local `.lrc` sidecar file next to a local track
//!   3. cached result (including embedded tags saved during library scan)
//!   4. online providers ranked automatically: AMLL TTML DB (Spotify ID),
//!      lrc.red and LRCLIB, then the best public search result, then
//!      Lyrics.ovh as a plain-text fallback
//!
//! Only positive results are cached. Misses are never cached so retries and
//! manual searches stay useful.

use std::path::{Path, PathBuf};
use std::time::Duration;

use futures::future::join_all;
use reqwest::StatusCode;
use rusqlite::{params, Connection, OptionalExtension};
use serde_json::Value;
use url::form_urlencoded;

use crate::lrc;
use crate::models::{
    now_ms, LyricsCandidate, LyricsDoc, LyricsFetchResult, Track, TranslationResult,
};
use crate::settings;
use crate::state::AppState;

const AMLL_BASE: &str = "https://api.amll.dev";
const LRCRED_BASE: &str = "https://lrc.red";
const LRCLIB_BASE: &str = "https://lrclib.net";
const LYRICS_OVH_BASE: &str = "https://api.lyrics.ovh/v1";
const MYMEMORY_URL: &str = "https://api.mymemory.translated.net/get";

fn encode(value: &str) -> String {
    form_urlencoded::byte_serialize(value.as_bytes()).collect()
}

fn primary_artist(artist: &str) -> &str {
    let first = artist
        .split(|c| c == ',' || c == ';' || c == '&')
        .next()
        .unwrap_or(artist);
    let first = first.split(" feat.").next().unwrap_or(first);
    let first = first.split(" Feat.").next().unwrap_or(first);
    let first = first.split(" FEAT.").next().unwrap_or(first);
    first.trim()
}

fn normalize_for_match(text: &str) -> String {
    text.to_lowercase()
        .chars()
        .filter(|c| c.is_alphanumeric())
        .collect()
}

/// Normalizes a title for matching: bracketed qualifiers such as
/// "(Remastered)" or "[Live]" and common dash suffixes are removed so that
/// "Hello (Remastered)" matches "Hello". Duration checks still guard against
/// genuinely different versions.
fn normalize_title(text: &str) -> String {
    let mut base = String::with_capacity(text.len());
    let mut depth = 0usize;
    for ch in text.chars() {
        match ch {
            '(' | '[' | '{' => depth += 1,
            ')' | ']' | '}' => depth = depth.saturating_sub(1),
            _ if depth == 0 => base.push(ch),
            _ => {}
        }
    }
    let lower = base.to_lowercase();
    if let Some(pos) = lower.rfind(" - ") {
        let suffix = &lower[pos + 3..];
        let qualifiers = [
            "remaster",
            "live",
            "radio edit",
            "single",
            "album version",
            "mono",
            "stereo",
            "edit",
            "version",
        ];
        if qualifiers.iter().any(|q| suffix.contains(q)) {
            base.truncate(pos);
        }
    }
    normalize_for_match(&base)
}

/// Returns a confidence score when the candidate is very likely the same
/// recording. None means the candidate is rejected.
fn score_candidate(
    hit_title: &str,
    hit_artist: &str,
    hit_duration_ms: i64,
    want_title: &str,
    want_artist: &str,
    want_duration_ms: i64,
) -> Option<i32> {
    let want_t = normalize_title(want_title);
    let hit_t = normalize_title(hit_title);
    if want_t.is_empty() || hit_t.is_empty() {
        return None;
    }
    let title_score = if want_t == hit_t {
        100
    } else {
        let min_len = want_t.len().min(hit_t.len());
        let max_len = want_t.len().max(hit_t.len());
        let contains = hit_t.contains(&want_t) || want_t.contains(&hit_t);
        // "startswith" also covers "Song" vs "Song (Remastered)".
        let starts = hit_t.starts_with(&want_t) || want_t.starts_with(&hit_t);
        if (contains || starts) && min_len * 5 >= max_len * 3 && min_len >= 2 {
            70
        } else {
            return None;
        }
    };
    let mut score = title_score;

    let want_a = normalize_for_match(primary_artist(want_artist));
    let hit_a = normalize_for_match(primary_artist(hit_artist));
    if !want_a.is_empty() {
        // Compare the primary artist for equality. Substring matching would
        // accept tribute bands such as "Hello Adele Tribute" for "Adele".
        let artist_ok = !hit_a.is_empty() && hit_a == want_a;
        if !artist_ok {
            return None;
        }
        score += 35;
    }

    if want_duration_ms > 0 && hit_duration_ms > 0 {
        let diff = (want_duration_ms - hit_duration_ms).abs();
        if diff <= 4_000 {
            score += 25;
        } else if diff <= 10_000 {
            score += 10;
        } else {
            return None;
        }
    } else {
        score += 5;
    }

    if score >= 130 {
        Some(score)
    } else {
        None
    }
}

// ---------------------------------------------------------------------------
// Cache and override storage
// ---------------------------------------------------------------------------

fn read_cache(conn: &Connection, track_key: &str) -> Option<LyricsDoc> {
    let raw: String = conn
        .query_row(
            "SELECT doc_json FROM lyrics_cache WHERE track_key = ?1",
            params![track_key],
            |row| row.get(0),
        )
        .optional()
        .ok()
        .flatten()?;
    serde_json::from_str(&raw).ok()
}

fn read_override(conn: &Connection, track_key: &str) -> Option<LyricsDoc> {
    let raw: String = conn
        .query_row(
            "SELECT doc_json FROM lyrics_overrides WHERE track_key = ?1",
            params![track_key],
            |row| row.get(0),
        )
        .optional()
        .ok()
        .flatten()?;
    serde_json::from_str(&raw).ok()
}

fn write_cache(conn: &Connection, track_key: &str, doc: &LyricsDoc) -> Result<(), String> {
    let json = serde_json::to_string(doc).map_err(|e| format!("Could not encode lyrics: {e}"))?;
    let previous: Option<String> = conn
        .query_row(
            "SELECT doc_json FROM lyrics_cache WHERE track_key = ?1",
            params![track_key],
            |row| row.get(0),
        )
        .optional()
        .ok()
        .flatten();
    if previous.as_deref() != Some(json.as_str()) {
        // Translations belong to the previous lyric text.
        let _ = conn.execute(
            "DELETE FROM translations WHERE track_key = ?1",
            params![track_key],
        );
    }
    conn.execute(
        "INSERT INTO lyrics_cache (track_key, doc_json, synced, source, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?5)
         ON CONFLICT(track_key) DO UPDATE SET doc_json = excluded.doc_json, synced = excluded.synced,
             source = excluded.source, updated_at = excluded.updated_at",
        params![track_key, json, if doc.synced { 1 } else { 0 }, doc.source, now_ms()],
    )
    .map_err(|e| format!("Could not cache lyrics: {e}"))?;
    Ok(())
}

fn ok_result(doc: LyricsDoc, from_cache: bool, message: Option<String>) -> LyricsFetchResult {
    LyricsFetchResult {
        doc: Some(doc),
        status: "ok".to_string(),
        message,
        from_cache,
    }
}

fn missing_result(message: &str) -> LyricsFetchResult {
    LyricsFetchResult {
        doc: None,
        status: "missing".to_string(),
        message: Some(message.to_string()),
        from_cache: false,
    }
}

fn error_result(message: String) -> LyricsFetchResult {
    LyricsFetchResult {
        doc: None,
        status: "error".to_string(),
        message: Some(message),
        from_cache: false,
    }
}

// ---------------------------------------------------------------------------
// Local sidecar
// ---------------------------------------------------------------------------

fn read_sidecar(track: &Track) -> Option<LyricsDoc> {
    if track.provider != "local" {
        return None;
    }
    let local_path = track.local_path.as_ref()?;
    let base = PathBuf::from(local_path);
    let lower = base.with_extension("lrc");
    let upper = base.with_extension("LRC");
    let path = if lower.exists() {
        lower
    } else if upper.exists() {
        upper
    } else {
        return None;
    };
    let meta = std::fs::metadata(&path).ok()?;
    if meta.len() > 4 * 1024 * 1024 {
        return None;
    }
    let raw = std::fs::read_to_string(&path).ok()?;
    let doc = lrc::parse_lrc(&raw, "local", "Local .lrc file", "local");
    if doc.lines.is_empty() && !doc.instrumental {
        return None;
    }
    Some(doc)
}

// ---------------------------------------------------------------------------
// LRCLIB
// ---------------------------------------------------------------------------

fn doc_from_lrclib_record(record: &Value) -> Option<LyricsDoc> {
    if let Some(raw) = record
        .get("syncedLyrics")
        .and_then(|v| v.as_str())
        .filter(|s| !s.trim().is_empty())
    {
        let doc = lrc::parse_lrc(raw, "lrclib", "LRCLIB", "provider");
        if doc.synced && !doc.lines.is_empty() {
            return Some(doc);
        }
    }
    if record
        .get("instrumental")
        .and_then(|v| v.as_bool())
        .unwrap_or(false)
    {
        let mut doc = LyricsDoc::new(Vec::new(), true, "lrclib", "LRCLIB", "provider");
        doc.instrumental = true;
        return Some(doc);
    }
    if let Some(raw) = record
        .get("plainLyrics")
        .and_then(|v| v.as_str())
        .filter(|s| !s.trim().is_empty())
    {
        let mut doc = lrc::parse_lrc(raw, "lrclib", "LRCLIB (plain text)", "provider");
        doc.source_label = "LRCLIB (plain text)".to_string();
        if !doc.lines.is_empty() {
            return Some(doc);
        }
    }
    None
}

fn lrclib_error(status: StatusCode, body: &str) -> String {
    match status.as_u16() {
        404 => "LRCLIB has no lyrics for this track.".to_string(),
        429 => "LRCLIB rate limit reached (429). Wait a moment and try again.".to_string(),
        _ => {
            let snippet: String = body.chars().take(160).collect();
            format!(
                "LRCLIB request failed ({}). {}",
                status.as_u16(),
                snippet.trim()
            )
        }
    }
}

async fn lrclib_get_exact(state: &AppState, track: &Track) -> Result<Option<Value>, String> {
    let url = {
        let mut serializer = form_urlencoded::Serializer::new(String::new());
        serializer.append_pair("track_name", track.title.trim());
        serializer.append_pair("artist_name", primary_artist(&track.artist));
        if !track.album.trim().is_empty() {
            serializer.append_pair("album_name", track.album.trim());
        }
        if track.duration_ms > 0 {
            serializer.append_pair("duration", &(track.duration_ms / 1000).to_string());
        }
        format!("{LRCLIB_BASE}/api/get?{}", serializer.finish())
    };
    let response = state
        .http
        .get(&url)
        .header("Accept", "application/json")
        .send()
        .await
        .map_err(|e| format!("Could not reach LRCLIB: {e}"))?;
    let status = response.status();
    if status == StatusCode::NOT_FOUND {
        return Ok(None);
    }
    let text = response.text().await.unwrap_or_default();
    if !status.is_success() {
        return Err(lrclib_error(status, &text));
    }
    let value: Value =
        serde_json::from_str(&text).map_err(|e| format!("LRCLIB returned invalid JSON: {e}"))?;
    Ok(Some(value))
}

async fn lrclib_search_raw(state: &AppState, query: &str) -> Result<Vec<Value>, String> {
    let url = format!("{LRCLIB_BASE}/api/search?q={}", encode(query));
    let response = state
        .http
        .get(&url)
        .header("Accept", "application/json")
        .send()
        .await
        .map_err(|e| format!("Could not reach LRCLIB: {e}"))?;
    let status = response.status();
    let text = response.text().await.unwrap_or_default();
    if status == StatusCode::NOT_FOUND {
        return Ok(Vec::new());
    }
    if !status.is_success() {
        return Err(lrclib_error(status, &text));
    }
    let value: Value =
        serde_json::from_str(&text).map_err(|e| format!("LRCLIB returned invalid JSON: {e}"))?;
    Ok(value.as_array().cloned().unwrap_or_default())
}

async fn lrclib_auto(state: &AppState, track: &Track) -> Result<Option<(LyricsDoc, i32)>, String> {
    match lrclib_get_exact(state, track).await {
        Ok(Some(record)) => {
            if let Some(doc) = doc_from_lrclib_record(&record) {
                // LRCLIB's exact-match endpoint validates title, artist and duration.
                return Ok(Some((doc, 170)));
            }
        }
        Ok(None) => {}
        Err(e) => return Err(e),
    }
    let query = format!("{} {}", track.title.trim(), primary_artist(&track.artist));
    let records = lrclib_search_raw(state, &query).await?;
    let mut best: Option<(i32, LyricsDoc)> = None;
    for record in &records {
        let title = record
            .get("trackName")
            .and_then(|v| v.as_str())
            .unwrap_or("");
        let artist = record
            .get("artistName")
            .and_then(|v| v.as_str())
            .unwrap_or("");
        let duration_ms = record
            .get("duration")
            .and_then(|v| v.as_f64())
            .map(|s| (s * 1000.0) as i64)
            .unwrap_or(0);
        let Some(base_score) = score_candidate(
            title,
            artist,
            duration_ms,
            &track.title,
            &track.artist,
            track.duration_ms,
        ) else {
            continue;
        };
        let Some(doc) = doc_from_lrclib_record(record) else {
            continue;
        };
        let bonus = if doc.synced { 5 } else { 0 };
        let score = base_score + bonus;
        // Re-check the confidence threshold after the synced bonus.
        if score < 130 {
            continue;
        }
        if best.as_ref().map(|(s, _)| score > *s).unwrap_or(true) {
            best = Some((score, doc));
        }
    }
    Ok(best.map(|(score, doc)| (doc, score)))
}

async fn lrclib_auto_wrapper(state: &AppState, track: &Track) -> ProviderOutcome {
    match lrclib_auto(state, track).await {
        Ok(Some((doc, score))) => ProviderOutcome {
            doc: Some(doc),
            error: None,
            score,
        },
        Ok(None) => ProviderOutcome::default(),
        Err(e) => ProviderOutcome {
            doc: None,
            error: Some(e),
            score: 0,
        },
    }
}

// ---------------------------------------------------------------------------
// AMLL TTML DB (https://api.amll.dev)
// ---------------------------------------------------------------------------

fn doc_from_amll_value(data: &Value) -> Result<Option<LyricsDoc>, String> {
    let Some(raw) = data
        .get("lyrics")
        .and_then(|v| v.as_str())
        .filter(|s| !s.trim().is_empty())
    else {
        return Ok(None);
    };
    let parsed = lrc::parse_ttml(raw, "amll", "AMLL TTML DB", "provider");
    match parsed {
        Some(mut doc) => {
            if doc.lines.is_empty() {
                return Ok(None);
            }
            doc.source_url = Some("https://amll.dev/".to_string());
            Ok(Some(doc))
        }
        None => Err("AMLL returned TTML that could not be parsed.".to_string()),
    }
}

async fn amll_get(state: &AppState, query: &str) -> Result<Option<LyricsDoc>, String> {
    let url = format!("{AMLL_BASE}/v1/lyrics/get?{query}");
    let response = state
        .http
        .get(&url)
        .header("Accept", "application/json")
        .send()
        .await
        .map_err(|e| format!("Could not reach AMLL TTML DB: {e}"))?;
    let status = response.status();
    let text = response.text().await.unwrap_or_default();
    if status == StatusCode::NOT_FOUND {
        return Ok(None);
    }
    if !status.is_success() {
        return Err(format!("AMLL request failed ({}).", status.as_u16()));
    }
    let value: Value =
        serde_json::from_str(&text).map_err(|e| format!("AMLL returned invalid JSON: {e}"))?;
    let data = value
        .get("data")
        .ok_or_else(|| "AMLL response had no data.".to_string())?;
    doc_from_amll_value(data)
}

async fn amll_by_spotify(state: &AppState, spotify_id: &str) -> Result<Option<LyricsDoc>, String> {
    let id = spotify_id.trim();
    if id.is_empty() || !id.chars().all(|c| c.is_ascii_alphanumeric()) {
        return Ok(None);
    }
    amll_get(state, &format!("spotifyId={}", encode(id))).await
}

async fn amll_by_id(state: &AppState, id: &str) -> Result<Option<LyricsDoc>, String> {
    if id.is_empty() || !id.chars().all(|c| c.is_ascii_digit()) {
        return Err("Invalid AMLL lyric id.".to_string());
    }
    amll_get(state, &format!("id={id}")).await
}

async fn amll_search_raw(state: &AppState, query: &str) -> Result<Vec<LyricsCandidate>, String> {
    let url = format!(
        "{AMLL_BASE}/v1/lyrics/search?q={}&pageSize=10",
        encode(query)
    );
    let response = state
        .http
        .get(&url)
        .header("Accept", "application/json")
        .send()
        .await
        .map_err(|e| format!("Could not reach AMLL TTML DB: {e}"))?;
    let status = response.status();
    let text = response.text().await.unwrap_or_default();
    if !status.is_success() {
        return Err(format!("AMLL search failed ({}).", status.as_u16()));
    }
    let value: Value =
        serde_json::from_str(&text).map_err(|e| format!("AMLL returned invalid JSON: {e}"))?;
    let items = value
        .pointer("/data/items")
        .and_then(|v| v.as_array())
        .cloned()
        .unwrap_or_default();
    let mut out = Vec::new();
    for item in items {
        let Some(id) = item.get("id").and_then(|v| v.as_i64()) else {
            continue;
        };
        let title = item
            .get("musicNames")
            .and_then(|v| v.as_array())
            .and_then(|a| a.first())
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .to_string();
        let artist = item
            .get("artistNames")
            .and_then(|v| v.as_array())
            .map(|a| {
                a.iter()
                    .filter_map(|v| v.as_str())
                    .collect::<Vec<_>>()
                    .join(", ")
            })
            .unwrap_or_default();
        let album = item
            .get("albumNames")
            .and_then(|v| v.as_array())
            .and_then(|a| a.first())
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .to_string();
        if title.is_empty() {
            continue;
        }
        out.push(LyricsCandidate {
            id: format!("amll:{id}"),
            title,
            artist,
            album,
            duration_ms: 0,
            synced: true,
            source: "amll".to_string(),
        });
    }
    Ok(out)
}

async fn amll_auto_wrapper(state: &AppState, track: &Track) -> ProviderOutcome {
    let Some(spotify_id) = track.spotify_id.as_deref().filter(|s| !s.is_empty()) else {
        return ProviderOutcome::default();
    };
    match amll_by_spotify(state, spotify_id).await {
        Ok(Some(doc)) => ProviderOutcome {
            doc: Some(doc),
            error: None,
            // A Spotify-ID lookup is an exact identity match.
            score: 170,
        },
        Ok(None) => ProviderOutcome::default(),
        Err(e) => ProviderOutcome {
            doc: None,
            error: Some(e),
            score: 0,
        },
    }
}

// ---------------------------------------------------------------------------
// lrc.red
// ---------------------------------------------------------------------------

fn valid_isrc(isrc: &str) -> bool {
    isrc.len() == 12 && isrc.chars().all(|c| c.is_ascii_alphanumeric())
}

fn lrcred_error(status: StatusCode) -> String {
    match status.as_u16() {
        404 => "lrc.red has no lyrics for this track.".to_string(),
        429 => "lrc.red rate limit reached (429). Wait a moment and try again.".to_string(),
        _ => format!("lrc.red request failed ({}).", status.as_u16()),
    }
}

async fn lrcred_search_raw(state: &AppState, query: &str) -> Result<Vec<Value>, String> {
    let url = format!("{LRCRED_BASE}/search.json?q={}", encode(query));
    let response = state
        .http
        .get(&url)
        .header("Accept", "application/json")
        .send()
        .await
        .map_err(|e| format!("Could not reach lrc.red: {e}"))?;
    let status = response.status();
    let text = response.text().await.unwrap_or_default();
    if status == StatusCode::NOT_FOUND {
        return Ok(Vec::new());
    }
    if !status.is_success() {
        return Err(lrcred_error(status));
    }
    let value: Value =
        serde_json::from_str(&text).map_err(|e| format!("lrc.red returned invalid JSON: {e}"))?;
    Ok(value
        .get("hits")
        .and_then(|v| v.as_array())
        .cloned()
        .unwrap_or_default())
}

async fn lrcred_ttml(state: &AppState, isrc: &str) -> Result<Option<LyricsDoc>, String> {
    let isrc = isrc.trim().to_ascii_uppercase();
    if !valid_isrc(&isrc) {
        return Err("Invalid lrc.red ISRC.".to_string());
    }
    let url = format!("{LRCRED_BASE}/s/{isrc}.ttml");
    let response = state
        .http
        .get(&url)
        .header(
            "Accept",
            "application/ttml+xml, application/xml;q=0.9, */*;q=0.5",
        )
        .send()
        .await
        .map_err(|e| format!("Could not reach lrc.red: {e}"))?;
    let status = response.status();
    if status == StatusCode::NOT_FOUND {
        return Ok(None);
    }
    if !status.is_success() {
        return Err(lrcred_error(status));
    }
    let text = response.text().await.unwrap_or_default();
    match lrc::parse_ttml(&text, "lrcred", "lrc.red", "provider") {
        Some(mut doc) if !doc.lines.is_empty() => {
            doc.source_url = Some(format!("{LRCRED_BASE}/s/{isrc}"));
            Ok(Some(doc))
        }
        Some(_) => Ok(None),
        None => Err("lrc.red returned TTML that could not be parsed.".to_string()),
    }
}

async fn lrcred_auto(state: &AppState, track: &Track) -> Result<Option<(LyricsDoc, i32)>, String> {
    let query = format!("{} {}", track.title.trim(), primary_artist(&track.artist));
    let hits = lrcred_search_raw(state, &query).await?;
    let mut best: Option<(i32, String)> = None;
    for hit in &hits {
        let Some(isrc) = hit
            .get("isrc")
            .and_then(|v| v.as_str())
            .map(|s| s.trim().to_ascii_uppercase())
            .filter(|s| valid_isrc(s))
        else {
            continue;
        };
        let title = hit.get("title").and_then(|v| v.as_str()).unwrap_or("");
        let artist = hit.get("artist").and_then(|v| v.as_str()).unwrap_or("");
        let duration_ms = hit
            .get("duration")
            .and_then(|v| v.as_f64())
            .map(|s| (s * 1000.0) as i64)
            .unwrap_or(0);
        let Some(score) = score_candidate(
            title,
            artist,
            duration_ms,
            &track.title,
            &track.artist,
            track.duration_ms,
        ) else {
            continue;
        };
        if best.as_ref().map(|(s, _)| score > *s).unwrap_or(true) {
            best = Some((score, isrc));
        }
    }
    let Some((score, isrc)) = best else {
        return Ok(None);
    };
    Ok(lrcred_ttml(state, &isrc).await?.map(|doc| (doc, score)))
}

async fn lrcred_auto_wrapper(state: &AppState, track: &Track) -> ProviderOutcome {
    match lrcred_auto(state, track).await {
        Ok(Some((doc, score))) => ProviderOutcome {
            doc: Some(doc),
            error: None,
            score,
        },
        Ok(None) => ProviderOutcome::default(),
        Err(e) => ProviderOutcome {
            doc: None,
            error: Some(e),
            score: 0,
        },
    }
}

// ---------------------------------------------------------------------------
// Lyrics.ovh fallback
// ---------------------------------------------------------------------------

async fn lyrics_ovh_auto(state: &AppState, track: &Track) -> ProviderOutcome {
    let artist = primary_artist(&track.artist);
    if artist.is_empty() || track.title.trim().is_empty() {
        return ProviderOutcome::default();
    }
    let url = format!(
        "{LYRICS_OVH_BASE}/{}/{}",
        encode(artist),
        encode(track.title.trim())
    );
    let response = match state
        .http
        .get(&url)
        .header("Accept", "application/json")
        .send()
        .await
    {
        Ok(r) => r,
        Err(e) => {
            return ProviderOutcome {
                doc: None,
                error: Some(format!("Could not reach Lyrics.ovh: {e}")),
                score: 0,
            }
        }
    };
    let status = response.status();
    if status == StatusCode::NOT_FOUND {
        return ProviderOutcome::default();
    }
    let text = response.text().await.unwrap_or_default();
    if !status.is_success() {
        let error = if status == StatusCode::TOO_MANY_REQUESTS {
            "Lyrics.ovh rate limit reached (429).".to_string()
        } else {
            format!("Lyrics.ovh request failed ({}).", status.as_u16())
        };
        return ProviderOutcome {
            doc: None,
            error: Some(error),
            score: 0,
        };
    }
    let value: Value = match serde_json::from_str(&text) {
        Ok(v) => v,
        Err(e) => {
            return ProviderOutcome {
                doc: None,
                error: Some(format!("Lyrics.ovh returned invalid JSON: {e}")),
                score: 0,
            }
        }
    };
    let Some(raw) = value
        .get("lyrics")
        .and_then(|v| v.as_str())
        .filter(|s| !s.trim().is_empty())
    else {
        return ProviderOutcome::default();
    };
    let doc = lrc::parse_lrc(raw, "lyrics.ovh", "Lyrics.ovh (plain text)", "provider");
    if doc.lines.is_empty() {
        return ProviderOutcome::default();
    }
    ProviderOutcome {
        doc: Some(doc),
        error: None,
        score: 0,
    }
}

// ---------------------------------------------------------------------------
// Fetch chain
// ---------------------------------------------------------------------------

#[derive(Default)]
struct ProviderOutcome {
    doc: Option<LyricsDoc>,
    error: Option<String>,
    /// Match confidence for the returned document (higher is better).
    score: i32,
}

fn doc_rank(doc: &LyricsDoc) -> u8 {
    if doc.word_synced && doc.lines.iter().any(|l| !l.words.is_empty()) {
        3
    } else if doc.synced {
        2
    } else if doc.instrumental {
        2
    } else {
        1
    }
}

/// Picks the highest-ranked document: word-synced beats line-synced, which
/// beats instrumental and plain text. Ties go to the better match score, then
/// to the earlier provider (AMLL, lrc.red, LRCLIB).
fn choose_best_doc(candidates: &[(LyricsDoc, i32)]) -> Option<usize> {
    let mut best: Option<usize> = None;
    for (index, (doc, score)) in candidates.iter().enumerate() {
        let better = match best {
            Some(current) => {
                let (best_doc, best_score) = &candidates[current];
                (doc_rank(doc), *score) > (doc_rank(best_doc), *best_score)
            }
            None => true,
        };
        if better {
            best = Some(index);
        }
    }
    best
}

fn provider_priority(source: &str) -> u8 {
    match source {
        "amll" => 3,
        "lrc.red" => 2,
        "lrclib" => 1,
        _ => 0,
    }
}

/// Ranks public search results for a track by match confidence, then synced
/// lyrics, then provider preference. Results that fail the strict title,
/// artist and duration checks are dropped.
fn rank_public_candidates(track: &Track, candidates: &[LyricsCandidate]) -> Vec<usize> {
    let mut ranked: Vec<(usize, i32, u8, u8)> = Vec::new();
    for (index, candidate) in candidates.iter().enumerate() {
        let Some(score) = score_candidate(
            &candidate.title,
            &candidate.artist,
            candidate.duration_ms,
            &track.title,
            &track.artist,
            track.duration_ms,
        ) else {
            continue;
        };
        let synced = if candidate.synced { 1u8 } else { 0u8 };
        ranked.push((index, score, synced, provider_priority(&candidate.source)));
    }
    ranked.sort_by(|a, b| {
        b.1.cmp(&a.1)
            .then(b.2.cmp(&a.2))
            .then(b.3.cmp(&a.3))
            .then(a.0.cmp(&b.0))
    });
    ranked.into_iter().map(|(index, _, _, _)| index).collect()
}

/// Automatic fallback: when no provider returned a strictly validated result,
/// use the highest-ranked public search result instead of asking the user.
async fn public_fallback(state: &AppState, track: &Track) -> Result<Option<LyricsDoc>, String> {
    let query = format!("{} {}", track.title.trim(), primary_artist(&track.artist));
    let (candidates, errors) = search_public_candidates(state, &query).await;
    let ranked = rank_public_candidates(track, &candidates);
    for index in ranked.into_iter().take(3) {
        if let Ok(doc) = fetch_candidate(state, &candidates[index].id).await {
            return Ok(Some(doc));
        }
    }
    if candidates.is_empty() && !errors.is_empty() {
        return Err(errors.join(" "));
    }
    Ok(None)
}

/// Fetches from the online providers. Returns the chosen document (if any)
/// and a list of provider errors that did not prevent a result.
async fn fetch_online(state: &AppState, track: &Track) -> (Option<LyricsDoc>, Vec<String>) {
    let (amll, lrcred, lrclib) = tokio::join!(
        amll_auto_wrapper(state, track),
        lrcred_auto_wrapper(state, track),
        lrclib_auto_wrapper(state, track),
    );
    let mut errors: Vec<String> = Vec::new();
    let mut candidates: Vec<(LyricsDoc, i32)> = Vec::new();
    for outcome in [amll, lrcred, lrclib] {
        if let Some(error) = outcome.error {
            errors.push(error);
        }
        if let Some(doc) = outcome.doc {
            candidates.push((doc, outcome.score));
        }
    }

    // Highest-ranked result wins: lyric quality first, then match score,
    // then provider order (AMLL, lrc.red, LRCLIB).
    if let Some(index) = choose_best_doc(&candidates) {
        return (Some(candidates.swap_remove(index).0), errors);
    }

    // Nothing passed the strict checks: automatically select the best public
    // search result instead of asking the user which source to use.
    match public_fallback(state, track).await {
        Ok(Some(doc)) => return (Some(doc), errors),
        Ok(None) => {}
        Err(error) => errors.push(error),
    }

    // Nothing matched: try Lyrics.ovh as an unscoped plain-text last resort.
    let ovh = lyrics_ovh_auto(state, track).await;
    if let Some(error) = ovh.error {
        errors.push(error);
    }
    if let Some(doc) = ovh.doc {
        if doc_rank(&doc) >= 1 && !doc.lines.is_empty() {
            return (Some(doc), errors);
        }
    }
    (None, errors)
}

pub async fn fetch_lyrics(state: &AppState, track: &Track, force: bool) -> LyricsFetchResult {
    let key = track.id.clone();
    let conn = match state.db() {
        Ok(c) => c,
        Err(e) => return error_result(e),
    };

    // 1. User overrides always win.
    if let Some(doc) = read_override(&conn, &key) {
        return ok_result(doc, false, None);
    }

    // 2. Sidecar LRC next to a local file.
    if let Some(doc) = read_sidecar(track) {
        let _ = write_cache(&conn, &key, &doc);
        return ok_result(doc, false, None);
    }

    // 3. Cache (includes embedded tags and previous positive provider results).
    let cached = read_cache(&conn, &key);
    if !force {
        if let Some(doc) = cached {
            return ok_result(doc, true, None);
        }
    }
    drop(conn);

    // 4. Online providers.
    let (doc, errors) = fetch_online(state, track).await;
    if let Some(doc) = doc {
        if let Ok(conn) = state.db() {
            let _ = write_cache(&conn, &key, &doc);
        }
        return ok_result(doc, false, None);
    }
    if let Some(cached_doc) = cached {
        let message = if errors.is_empty() {
            "No lyrics were found online. Showing the previously saved lyrics.".to_string()
        } else {
            format!(
                "Could not refresh lyrics ({}). Showing the previously saved lyrics.",
                errors.join(" ")
            )
        };
        return ok_result(cached_doc, true, Some(message));
    }
    if errors.is_empty() {
        missing_result(
            "No lyrics were found for this track. Search manually or import an .lrc or .ttml file.",
        )
    } else {
        error_result(format!(
            "Lyrics could not be loaded from the online providers. {}",
            errors.join(" ")
        ))
    }
}

// ---------------------------------------------------------------------------
// Manual search
// ---------------------------------------------------------------------------

/// Queries the three public lyrics catalogs and returns their raw candidates
/// together with any provider errors.
async fn search_public_candidates(
    state: &AppState,
    q: &str,
) -> (Vec<LyricsCandidate>, Vec<String>) {
    let (lrcred_res, amll_res, lrclib_res) = tokio::join!(
        lrcred_search_raw(state, q),
        amll_search_raw(state, q),
        lrclib_search_raw(state, q),
    );
    let mut candidates: Vec<LyricsCandidate> = Vec::new();
    let mut errors: Vec<String> = Vec::new();

    match lrcred_res {
        Ok(hits) => {
            for hit in hits.into_iter().take(10) {
                let Some(isrc) = hit
                    .get("isrc")
                    .and_then(|v| v.as_str())
                    .map(|s| s.trim().to_ascii_uppercase())
                    .filter(|s| valid_isrc(s))
                else {
                    continue;
                };
                let title = hit
                    .get("title")
                    .and_then(|v| v.as_str())
                    .unwrap_or("")
                    .to_string();
                if title.is_empty() {
                    continue;
                }
                candidates.push(LyricsCandidate {
                    id: format!("lrcred:{isrc}"),
                    title,
                    artist: hit
                        .get("artist")
                        .and_then(|v| v.as_str())
                        .unwrap_or("")
                        .to_string(),
                    album: hit
                        .get("album")
                        .and_then(|v| v.as_str())
                        .unwrap_or("")
                        .to_string(),
                    duration_ms: hit
                        .get("duration")
                        .and_then(|v| v.as_f64())
                        .map(|s| (s * 1000.0) as i64)
                        .unwrap_or(0),
                    synced: true,
                    source: "lrc.red".to_string(),
                });
            }
        }
        Err(e) => errors.push(e),
    }
    match amll_res {
        Ok(list) => candidates.extend(list),
        Err(e) => errors.push(e),
    }
    match lrclib_res {
        Ok(records) => {
            for record in records.into_iter().take(10) {
                let Some(id) = record.get("id").and_then(|v| v.as_i64()) else {
                    continue;
                };
                let title = record
                    .get("trackName")
                    .and_then(|v| v.as_str())
                    .unwrap_or("")
                    .to_string();
                if title.is_empty() {
                    continue;
                }
                let synced_text = record
                    .get("syncedLyrics")
                    .and_then(|v| v.as_str())
                    .unwrap_or("")
                    .trim()
                    .to_string();
                let plain_text = record
                    .get("plainLyrics")
                    .and_then(|v| v.as_str())
                    .unwrap_or("")
                    .trim()
                    .to_string();
                let instrumental = record
                    .get("instrumental")
                    .and_then(|v| v.as_bool())
                    .unwrap_or(false);
                if synced_text.is_empty() && plain_text.is_empty() && !instrumental {
                    continue;
                }
                candidates.push(LyricsCandidate {
                    id: format!("lrclib:{id}"),
                    title,
                    artist: record
                        .get("artistName")
                        .and_then(|v| v.as_str())
                        .unwrap_or("")
                        .to_string(),
                    album: record
                        .get("albumName")
                        .and_then(|v| v.as_str())
                        .unwrap_or("")
                        .to_string(),
                    duration_ms: record
                        .get("duration")
                        .and_then(|v| v.as_f64())
                        .map(|s| (s * 1000.0) as i64)
                        .unwrap_or(0),
                    synced: !synced_text.is_empty()
                        || record
                            .get("hasWordSync")
                            .and_then(|v| v.as_bool())
                            .unwrap_or(false),
                    source: "lrclib".to_string(),
                });
            }
        }
        Err(e) => errors.push(e),
    }

    (candidates, errors)
}

pub async fn manual_search(
    state: &AppState,
    track: &Track,
    query: Option<String>,
) -> Result<Vec<LyricsCandidate>, String> {
    let custom = query
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());
    let q = custom
        .unwrap_or_else(|| format!("{} {}", track.title.trim(), primary_artist(&track.artist)));
    let (candidates, errors) = search_public_candidates(state, &q).await;
    if candidates.is_empty() && !errors.is_empty() {
        return Err(format!("Lyrics search failed. {}", errors.join(" ")));
    }
    Ok(candidates)
}

async fn lrclib_by_id(state: &AppState, id: &str) -> Result<Option<LyricsDoc>, String> {
    if id.is_empty() || !id.chars().all(|c| c.is_ascii_digit()) {
        return Err("Invalid LRCLIB id.".to_string());
    }
    let url = format!("{LRCLIB_BASE}/api/get/{id}");
    let response = state
        .http
        .get(&url)
        .header("Accept", "application/json")
        .send()
        .await
        .map_err(|e| format!("Could not reach LRCLIB: {e}"))?;
    let status = response.status();
    if status == StatusCode::NOT_FOUND {
        return Ok(None);
    }
    let text = response.text().await.unwrap_or_default();
    if !status.is_success() {
        return Err(lrclib_error(status, &text));
    }
    let value: Value =
        serde_json::from_str(&text).map_err(|e| format!("LRCLIB returned invalid JSON: {e}"))?;
    Ok(doc_from_lrclib_record(&value))
}

pub async fn fetch_candidate(state: &AppState, candidate_id: &str) -> Result<LyricsDoc, String> {
    let (source, id) = candidate_id
        .split_once(':')
        .ok_or_else(|| "Invalid lyrics candidate id.".to_string())?;
    let doc = match source {
        "amll" => amll_by_id(state, id).await?,
        "lrcred" => lrcred_ttml(state, id).await?,
        "lrclib" => lrclib_by_id(state, id).await?,
        _ => return Err("Unknown lyrics source.".to_string()),
    };
    doc.filter(|d| !d.lines.is_empty() || d.instrumental)
        .ok_or_else(|| "These lyrics are no longer available from the provider.".to_string())
}

// ---------------------------------------------------------------------------
// Overrides, import and export
// ---------------------------------------------------------------------------

pub fn save_override(
    state: &AppState,
    track_key: &str,
    mut doc: LyricsDoc,
) -> Result<LyricsDoc, String> {
    doc = lrc::sanitize_doc(doc);
    if doc.lines.is_empty() && !doc.instrumental {
        return Err("Lyrics need at least one lyric line.".to_string());
    }
    doc.origin = match doc.origin.as_str() {
        "imported" => "imported".to_string(),
        "provider" => "provider".to_string(),
        _ => "edited".to_string(),
    };
    doc.updated_at = now_ms();
    let json = serde_json::to_string(&doc).map_err(|e| format!("Could not encode lyrics: {e}"))?;
    let conn = state.db()?;
    conn.execute(
        "INSERT INTO lyrics_overrides (track_key, doc_json, updated_at) VALUES (?1, ?2, ?3)
         ON CONFLICT(track_key) DO UPDATE SET doc_json = excluded.doc_json, updated_at = excluded.updated_at",
        params![track_key, json, now_ms()],
    )
    .map_err(|e| format!("Could not save lyrics override: {e}"))?;
    let _ = write_cache(&conn, track_key, &doc);
    let _ = conn.execute(
        "DELETE FROM translations WHERE track_key = ?1",
        params![track_key],
    );
    Ok(doc)
}

pub fn reset_override(state: &AppState, track_key: &str) -> Result<(), String> {
    let conn = state.db()?;
    conn.execute(
        "DELETE FROM lyrics_overrides WHERE track_key = ?1",
        params![track_key],
    )
    .map_err(|e| e.to_string())?;
    conn.execute(
        "DELETE FROM lyrics_cache WHERE track_key = ?1",
        params![track_key],
    )
    .map_err(|e| e.to_string())?;
    conn.execute(
        "DELETE FROM translations WHERE track_key = ?1",
        params![track_key],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}

fn parse_imported_text(raw: &str, file_name: &str) -> Result<LyricsDoc, String> {
    let trimmed = raw.trim_start_matches('\u{feff}').trim_start();
    let lower_name = file_name.to_ascii_lowercase();
    let looks_ttml = lower_name.ends_with(".ttml")
        || lower_name.ends_with(".xml")
        || trimmed.starts_with("<tt")
        || trimmed.starts_with("<?xml");
    let mut doc = if looks_ttml {
        lrc::parse_ttml(raw, "import", "Imported file", "imported")
            .ok_or_else(|| "This TTML file did not contain any timed lyric lines.".to_string())?
    } else {
        lrc::parse_lrc(raw, "import", "Imported file", "imported")
    };
    doc.origin = "imported".to_string();
    doc.source_label = format!("Imported file · {file_name}");
    Ok(doc)
}

pub fn parse_lyrics_file(path: &str) -> Result<LyricsDoc, String> {
    let file = Path::new(path);
    let meta = std::fs::metadata(file).map_err(|e| format!("Could not open the file: {e}"))?;
    if meta.len() > 12 * 1024 * 1024 {
        return Err("The lyrics file is larger than 12 MB.".to_string());
    }
    let raw = std::fs::read_to_string(file)
        .map_err(|e| format!("Could not read the file as text: {e}"))?;
    let name = file
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or("lyrics");
    let doc = parse_imported_text(&raw, name)?;
    if doc.lines.is_empty() && !doc.instrumental {
        return Err("No lyric lines were found in this file.".to_string());
    }
    Ok(doc)
}

pub fn export_lyrics_file(path: &str, doc: &LyricsDoc) -> Result<String, String> {
    let clean = lrc::sanitize_doc(doc.clone());
    if clean.lines.is_empty() {
        return Err("There are no lyric lines to export.".to_string());
    }
    let mut target = PathBuf::from(path);
    if target.extension().is_none() {
        target.set_extension("lrc");
    }
    if let Some(parent) = target.parent() {
        if !parent.as_os_str().is_empty() {
            std::fs::create_dir_all(parent)
                .map_err(|e| format!("Could not create the export folder: {e}"))?;
        }
    }
    let text = lrc::format_lrc(&clean);
    std::fs::write(&target, text).map_err(|e| format!("Could not write the lyrics file: {e}"))?;
    Ok(target.to_string_lossy().to_string())
}

// ---------------------------------------------------------------------------
// Translation (MyMemory)
// ---------------------------------------------------------------------------

const MAX_TRANSLATE_LINES: usize = 80;
const MAX_LINE_CHARS: usize = 480;

fn read_translation(
    conn: &Connection,
    track_key: &str,
    lang: &str,
    expected_len: usize,
) -> Option<Vec<String>> {
    let raw: String = conn
        .query_row(
            "SELECT lines_json FROM translations WHERE track_key = ?1 AND lang = ?2",
            params![track_key, lang],
            |row| row.get(0),
        )
        .optional()
        .ok()
        .flatten()?;
    let lines: Vec<String> = serde_json::from_str(&raw).ok()?;
    if lines.len() == expected_len {
        Some(lines)
    } else {
        None
    }
}

fn save_translation(
    conn: &Connection,
    track_key: &str,
    lang: &str,
    lines: &[String],
) -> Result<(), String> {
    let json =
        serde_json::to_string(lines).map_err(|e| format!("Could not encode translation: {e}"))?;
    conn.execute(
        "INSERT INTO translations (track_key, lang, lines_json, updated_at) VALUES (?1, ?2, ?3, ?4)
         ON CONFLICT(track_key, lang) DO UPDATE SET lines_json = excluded.lines_json, updated_at = excluded.updated_at",
        params![track_key, lang, json, now_ms()],
    )
    .map_err(|e| format!("Could not cache translation: {e}"))?;
    Ok(())
}

/// Decodes HTML entities that MyMemory leaves in translated text.
pub fn decode_entities(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    let mut rest = input;
    while let Some(idx) = rest.find('&') {
        out.push_str(&rest[..idx]);
        let after = &rest[idx..];
        if let Some(semi) = after.find(';').filter(|s| *s <= 12) {
            let entity = &after[1..semi];
            let decoded: Option<String> = match entity.to_ascii_lowercase().as_str() {
                "amp" => Some("&".to_string()),
                "lt" => Some("<".to_string()),
                "gt" => Some(">".to_string()),
                "quot" => Some("\"".to_string()),
                "apos" => Some("'".to_string()),
                "nbsp" => Some(" ".to_string()),
                _ => {
                    if let Some(num) = entity.strip_prefix('#') {
                        let code = if let Some(hex) =
                            num.strip_prefix('x').or_else(|| num.strip_prefix('X'))
                        {
                            u32::from_str_radix(hex, 16).ok()
                        } else {
                            num.parse::<u32>().ok()
                        };
                        code.and_then(char::from_u32).map(|c| c.to_string())
                    } else {
                        None
                    }
                }
            };
            if let Some(text) = decoded {
                out.push_str(&text);
                rest = &after[semi + 1..];
                continue;
            }
        }
        out.push('&');
        rest = &after[1..];
    }
    out.push_str(rest);
    out
}

async fn translate_line(state: &AppState, text: &str, lang: &str) -> Result<String, String> {
    let query = form_urlencoded::Serializer::new(String::new())
        .append_pair("q", text)
        .append_pair("langpair", &format!("Autodetect|{lang}"))
        .finish();
    let url = format!("{MYMEMORY_URL}?{query}");
    let response = state
        .http
        .get(&url)
        .header("Accept", "application/json")
        .send()
        .await
        .map_err(|e| format!("Could not reach the translation service: {e}"))?;
    let status = response.status();
    if status == StatusCode::TOO_MANY_REQUESTS {
        return Err(
            "MyMemory's rate limit was reached (429). Wait a little and try again.".to_string(),
        );
    }
    let body = response.text().await.unwrap_or_default();
    if !status.is_success() {
        return Err(format!("Translation request failed ({}).", status.as_u16()));
    }
    let value: Value = serde_json::from_str(&body)
        .map_err(|e| format!("Translation service returned invalid JSON: {e}"))?;
    if value
        .get("quotaFinished")
        .and_then(|v| v.as_bool())
        .unwrap_or(false)
    {
        return Err("MyMemory's free translation limit was reached. Try again later.".to_string());
    }
    let response_status = value
        .get("responseStatus")
        .and_then(|v| {
            v.as_i64()
                .or_else(|| v.as_str().and_then(|s| s.parse::<i64>().ok()))
        })
        .unwrap_or(200);
    if response_status != 200 {
        let details = value
            .get("responseDetails")
            .and_then(|v| v.as_str())
            .unwrap_or("The translation service rejected this request.");
        return Err(format!("MyMemory: {details}"));
    }
    let translated = value
        .pointer("/responseData/translatedText")
        .and_then(|v| v.as_str())
        .ok_or_else(|| "MyMemory returned no translation.".to_string())?;
    let decoded = decode_entities(translated).trim().to_string();
    if decoded.is_empty() {
        return Err("MyMemory returned an empty translation.".to_string());
    }
    Ok(decoded)
}

pub async fn translate_lyrics(
    state: &AppState,
    track_key: &str,
    lines: Vec<String>,
    lang: &str,
    force: bool,
) -> Result<TranslationResult, String> {
    let lang = settings::sanitize_language(lang);
    let pending_total = lines.iter().filter(|l| !l.trim().is_empty()).count();
    if pending_total == 0 {
        return Ok(TranslationResult {
            lang,
            lines: vec![String::new(); lines.len()],
            partial: false,
            warning: None,
        });
    }
    let conn = state.db()?;
    if !force {
        if let Some(cached) = read_translation(&conn, track_key, &lang, lines.len()) {
            return Ok(TranslationResult {
                lang,
                lines: cached,
                partial: false,
                warning: None,
            });
        }
    }
    drop(conn);

    let mut out: Vec<String> = vec![String::new(); lines.len()];
    let mut pending: Vec<usize> = Vec::new();
    let mut too_long = 0usize;
    for (i, line) in lines.iter().enumerate() {
        if line.trim().is_empty() {
            continue;
        }
        if line.chars().count() > MAX_LINE_CHARS {
            too_long += 1;
            continue;
        }
        pending.push(i);
    }
    let truncated = pending.len().saturating_sub(MAX_TRANSLATE_LINES);
    if truncated > 0 {
        pending.truncate(MAX_TRANSLATE_LINES);
    }
    if pending.is_empty() {
        return Ok(TranslationResult {
            lang,
            lines: out,
            partial: true,
            warning: Some("All lyric lines were too long to translate.".to_string()),
        });
    }

    let mut failures: Vec<String> = Vec::new();
    let mut succeeded = 0usize;
    for chunk in pending.chunks(4) {
        let futures = chunk
            .iter()
            .map(|&i| translate_line(state, &lines[i], &lang));
        let results = join_all(futures).await;
        for (&i, result) in chunk.iter().zip(results) {
            match result {
                Ok(text) => {
                    out[i] = text;
                    succeeded += 1;
                }
                Err(e) => failures.push(e),
            }
        }
        if pending.len() > 4 {
            tokio::time::sleep(Duration::from_millis(90)).await;
        }
    }

    if succeeded == 0 {
        return Err(failures
            .into_iter()
            .next()
            .unwrap_or_else(|| "Translation failed.".to_string()));
    }

    let partial = !failures.is_empty() || too_long > 0 || truncated > 0;
    let mut notes: Vec<String> = Vec::new();
    if !failures.is_empty() {
        notes.push(format!(
            "{} of {} lines could not be translated. {}",
            failures.len(),
            pending.len(),
            failures.first().cloned().unwrap_or_default()
        ));
    }
    if too_long > 0 {
        notes.push(format!("{too_long} long lines were left untranslated."));
    }
    if truncated > 0 {
        notes.push(format!(
            "Only the first {MAX_TRANSLATE_LINES} lines were translated."
        ));
    }
    if !partial {
        if let Ok(conn) = state.db() {
            let _ = save_translation(&conn, track_key, &lang, &out);
        }
    }
    Ok(TranslationResult {
        lang,
        lines: out,
        partial,
        warning: if notes.is_empty() {
            None
        } else {
            Some(notes.join(" "))
        },
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::models::{LyricLine, LyricWord};

    fn doc_with(synced: bool, word_synced: bool, source: &str) -> LyricsDoc {
        let lines = if word_synced {
            vec![LyricLine {
                start_ms: Some(0),
                end_ms: Some(1000),
                text: "Hello".to_string(),
                words: vec![LyricWord {
                    start_ms: 0,
                    end_ms: 1000,
                    text: "Hello".to_string(),
                }],
                translation: None,
                is_background: false,
            }]
        } else {
            Vec::new()
        };
        let mut doc = LyricsDoc::new(lines, synced, source, source, "provider");
        doc.word_synced = word_synced;
        doc
    }

    #[test]
    fn best_online_doc_prefers_quality_then_score() {
        let plain = doc_with(false, false, "lrclib");
        let synced_low = doc_with(true, false, "lrclib");
        let synced_high = doc_with(true, false, "lrc.red");
        let word = doc_with(true, true, "amll");

        // Line-synced lyrics beat plain text even with a lower match score.
        let candidates = vec![(plain.clone(), 170), (synced_low.clone(), 140)];
        assert_eq!(choose_best_doc(&candidates), Some(1));

        // Between two line-synced results, the better match score wins.
        let candidates = vec![(synced_low.clone(), 145), (synced_high.clone(), 160)];
        assert_eq!(choose_best_doc(&candidates), Some(1));

        // Equal quality and score keep the earlier provider.
        let candidates = vec![(synced_high.clone(), 160), (synced_low.clone(), 160)];
        assert_eq!(choose_best_doc(&candidates), Some(0));

        // Word-synced lyrics rank above line-synced lyrics.
        let candidates = vec![(synced_high.clone(), 170), (word.clone(), 140)];
        assert_eq!(choose_best_doc(&candidates), Some(1));

        assert_eq!(choose_best_doc(&[]), None);
    }

    #[test]
    fn public_candidates_are_ranked_by_match() {
        let track = Track {
            title: "Hello".to_string(),
            artist: "Adele".to_string(),
            duration_ms: 295_502,
            ..Track::empty()
        };
        let candidate =
            |id: &str, title: &str, artist: &str, duration_ms: i64, synced: bool, source: &str| {
                LyricsCandidate {
                    id: id.to_string(),
                    title: title.to_string(),
                    artist: artist.to_string(),
                    album: String::new(),
                    duration_ms,
                    synced,
                    source: source.to_string(),
                }
            };
        let candidates = vec![
            candidate("a", "Hello", "Adele", 295_500, false, "lrclib"),
            candidate("b", "Hello (Remastered)", "Adele", 288_000, true, "amll"),
            candidate("c", "Hello", "Adele", 295_502, true, "lrclib"),
            candidate("d", "Hello", "Hello Adele Tribute", 295_500, true, "lrclib"),
            candidate(
                "e",
                "Set Fire to the Rain",
                "Adele",
                241_000,
                true,
                "lrc.red",
            ),
        ];
        let ranked = rank_public_candidates(&track, &candidates);
        assert_eq!(ranked.first().copied(), Some(2));
        assert_eq!(ranked.len(), 3);
        assert!(!ranked.contains(&3));
        assert!(!ranked.contains(&4));
    }

    #[test]
    fn candidate_scoring_is_strict() {
        // Exact title, artist and close duration.
        assert!(score_candidate("Hello", "Adele", 295_500, "Hello", "Adele", 295_502).is_some());
        // Wrong artist is rejected even with an exact title.
        assert!(score_candidate(
            "Hello",
            "Hello Adele Tribute",
            295_500,
            "Hello",
            "Adele",
            295_502
        )
        .is_none());
        // Wrong song is rejected.
        assert!(score_candidate(
            "Set Fire to the Rain",
            "Adele",
            241_000,
            "Hello",
            "Adele",
            295_502
        )
        .is_none());
        // Duration far off is rejected.
        assert!(score_candidate("Hello", "Adele", 180_000, "Hello", "Adele", 295_502).is_none());
        // Remaster-style suffix is accepted.
        assert!(score_candidate(
            "Hello (Remastered)",
            "Adele",
            295_500,
            "Hello",
            "Adele",
            295_502
        )
        .is_some());
        // Multi-artist strings still match on the primary artist.
        assert!(score_candidate(
            "Hello",
            "Adele, Someone",
            295_502,
            "Hello",
            "Adele",
            295_502
        )
        .is_some());
    }

    #[test]
    fn entity_decoding_handles_named_and_numeric() {
        assert_eq!(
            decode_entities("I&#39;m &quot;fine&quot; &amp; &lt;ok&gt;"),
            "I'm \"fine\" & <ok>"
        );
        assert_eq!(decode_entities("caf&#233; &#x2665;"), "café ♥");
        assert_eq!(decode_entities("a & b"), "a & b");
        assert_eq!(decode_entities("&unknown;"), "&unknown;");
    }

    #[test]
    fn lrclib_doc_prefers_synced() {
        let record = serde_json::json!({
            "syncedLyrics": "[00:01.00]Hello\n[00:02.50]World\n",
            "plainLyrics": "Hello\nWorld",
            "instrumental": false
        });
        let doc = doc_from_lrclib_record(&record).unwrap();
        assert!(doc.synced);
        assert_eq!(doc.source_label, "LRCLIB");
        assert_eq!(doc.lines.len(), 2);
    }

    #[test]
    fn lrclib_plain_fallback() {
        let record =
            serde_json::json!({ "plainLyrics": "Line one\nLine two", "instrumental": false });
        let doc = doc_from_lrclib_record(&record).unwrap();
        assert!(!doc.synced);
        assert_eq!(doc.source_label, "LRCLIB (plain text)");
    }
}
