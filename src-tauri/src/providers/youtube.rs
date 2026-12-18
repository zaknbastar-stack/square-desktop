//! YouTube Music integration through the public InnerTube `WEB_REMIX` API.
//!
//! Search and catalogue browsing use the same unauthenticated JSON endpoints
//! as the YouTube Music web client. Playback is handled in the frontend by the
//! official embedded YouTube player. No signatures, stream URLs or protected
//! media are extracted.

use serde_json::{json, Value};

use crate::models::{Album, Artist, CollectionDetail, Playlist, SearchResults, Track};
use crate::state::AppState;

const INNERTUBE_BASE: &str = "https://music.youtube.com/youtubei/v1";
const CLIENT_VERSION: &str = "1.20251020.01.00";
const WEB_URL: &str = "https://music.youtube.com";

fn context() -> Value {
    json!({
        "client": {
            "clientName": "WEB_REMIX",
            "clientVersion": CLIENT_VERSION,
            "hl": "en",
            "gl": "US"
        }
    })
}

fn encode(value: &str) -> String {
    url::form_urlencoded::byte_serialize(value.as_bytes()).collect()
}

async fn post(state: &AppState, endpoint: &str, body: Value) -> Result<Value, String> {
    let url = format!("{INNERTUBE_BASE}/{endpoint}?prettyPrint=false");
    let response = state
        .http
        .post(&url)
        .header("Content-Type", "application/json")
        .header("Origin", "https://music.youtube.com")
        .header("Referer", "https://music.youtube.com/")
        .header("X-YouTube-Client-Name", "67")
        .header("X-YouTube-Client-Version", CLIENT_VERSION)
        .json(&body)
        .send()
        .await
        .map_err(|e| format!("Could not reach YouTube Music: {e}"))?;
    let status = response.status();
    let text = response.text().await.unwrap_or_default();
    if !status.is_success() {
        let message = serde_json::from_str::<Value>(&text)
            .ok()
            .and_then(|v| {
                v.pointer("/error/message")
                    .or_else(|| v.pointer("/error/status"))
                    .and_then(|m| m.as_str())
                    .map(|s| s.to_string())
            })
            .unwrap_or_default();
        let suffix = if message.is_empty() {
            String::new()
        } else {
            format!(" {message}")
        };
        return Err(format!(
            "YouTube Music request failed ({}).{suffix}",
            status.as_u16()
        ));
    }
    let value: Value = serde_json::from_str(&text)
        .map_err(|e| format!("YouTube Music returned an invalid response: {e}"))?;
    if let Some(error) = value.get("error") {
        let message = error
            .get("message")
            .and_then(|m| m.as_str())
            .unwrap_or("Unknown YouTube Music error");
        return Err(format!("YouTube Music error: {message}"));
    }
    Ok(value)
}

// ---------------------------------------------------------------------------
// Small JSON helpers
// ---------------------------------------------------------------------------

fn runs_raw(node: &Value) -> Option<String> {
    let runs = node.get("runs")?.as_array()?;
    let mut out = String::new();
    for run in runs {
        if let Some(text) = run.get("text").and_then(|t| t.as_str()) {
            out.push_str(text);
        }
    }
    Some(out)
}

/// Extracts text from a Music renderer text object (`runs` or `simpleText`).
fn text_of(node: &Value) -> String {
    if let Some(runs) = runs_raw(node) {
        return runs.trim().to_string();
    }
    if let Some(simple) = node.get("simpleText").and_then(|t| t.as_str()) {
        return simple.trim().to_string();
    }
    if let Some(content) = node.get("content").and_then(|t| t.as_str()) {
        return content.trim().to_string();
    }
    String::new()
}

fn opt_text(node: Option<&Value>) -> String {
    node.map(text_of).unwrap_or_default()
}

fn last_thumbnail_url(node: &Value) -> Option<String> {
    let arr = node.get("thumbnails")?.as_array()?;
    let last = arr.last()?;
    last.get("url")
        .and_then(|u| u.as_str())
        .filter(|s| !s.is_empty())
        .map(|s| s.to_string())
}

fn thumbnail_from_renderer(renderer: &Value) -> Option<String> {
    if let Some(thumbs) = renderer
        .pointer("/thumbnail/musicThumbnailRenderer/thumbnail")
        .and_then(last_thumbnail_url)
    {
        return Some(thumbs);
    }
    if let Some(thumbs) = renderer
        .pointer("/thumbnail/croppedSquareThumbnailRenderer/thumbnail")
        .and_then(last_thumbnail_url)
    {
        return Some(thumbs);
    }
    if let Some(thumbs) = renderer
        .pointer("/thumbnail/musicThumbnailRenderer")
        .and_then(last_thumbnail_url)
    {
        return Some(thumbs);
    }
    if let Some(thumbs) = renderer.get("thumbnail").and_then(last_thumbnail_url) {
        return Some(thumbs);
    }
    renderer
        .pointer("/thumbnailRenderer/musicThumbnailRenderer/thumbnail")
        .and_then(last_thumbnail_url)
}

fn parse_duration_text(text: &str) -> i64 {
    let trimmed = text.trim();
    if trimmed.is_empty() || !trimmed.contains(':') {
        return 0;
    }
    let parts: Vec<&str> = trimmed.split(':').collect();
    if parts.len() < 2 || parts.len() > 3 {
        return 0;
    }
    let mut total: i64 = 0;
    for part in parts {
        let Ok(value) = part.trim().parse::<i64>() else {
            return 0;
        };
        if value < 0 {
            return 0;
        }
        total = total * 60 + value;
    }
    total * 1000
}

/// Depth-first collection of every renderer under `key`, preserving document order.
fn collect_renderers<'a>(value: &'a Value, key: &str, out: &mut Vec<&'a Value>, depth: usize) {
    if depth > 60 {
        return;
    }
    match value {
        Value::Object(map) => {
            for (k, v) in map {
                if k == key {
                    if let Some(arr) = v.as_array() {
                        for item in arr {
                            out.push(item);
                        }
                        // Also descend in case this wrapper nests more targets.
                        for item in arr {
                            collect_renderers(item, key, out, depth + 1);
                        }
                    } else if v.is_object() {
                        out.push(v);
                    }
                    continue;
                }
                collect_renderers(v, key, out, depth + 1);
            }
        }
        Value::Array(arr) => {
            for item in arr {
                collect_renderers(item, key, out, depth + 1);
            }
        }
        _ => {}
    }
}

fn collect_ids(value: &Value, key: &str, out: &mut Vec<String>, depth: usize) {
    if depth > 30 || out.len() > 40 {
        return;
    }
    match value {
        Value::Object(map) => {
            for (k, v) in map {
                if k == key {
                    if let Some(s) = v.as_str() {
                        if !s.is_empty() {
                            out.push(s.to_string());
                        }
                    }
                }
                collect_ids(v, key, out, depth + 1);
            }
        }
        Value::Array(arr) => {
            for item in arr {
                collect_ids(item, key, out, depth + 1);
            }
        }
        _ => {}
    }
}

fn browse_endpoint_of(renderer: &Value) -> Option<&Value> {
    renderer
        .pointer("/navigationEndpoint/browseEndpoint")
        .or_else(|| renderer.get("browseEndpoint"))
}

fn page_type_of(renderer: &Value) -> String {
    browse_endpoint_of(renderer)
        .and_then(|b| {
            b.pointer(
                "/browseEndpointContextSupportedConfigs/browseEndpointContextMusicConfig/pageType",
            )
        })
        .and_then(|p| p.as_str())
        .unwrap_or("")
        .to_string()
}

fn browse_id_of(renderer: &Value) -> Option<String> {
    browse_endpoint_of(renderer)
        .and_then(|b| b.get("browseId"))
        .and_then(|v| v.as_str())
        .filter(|s| !s.is_empty())
        .map(|s| s.to_string())
}

fn flex_column_texts(renderer: &Value) -> Vec<String> {
    renderer
        .get("flexColumns")
        .and_then(|v| v.as_array())
        .map(|cols| {
            cols.iter()
                .map(|col| {
                    col.pointer("/musicResponsiveListItemFlexColumnRenderer/text")
                        .map(text_of)
                        .unwrap_or_default()
                })
                .collect()
        })
        .unwrap_or_default()
}

fn split_subtitle(text: &str) -> Vec<String> {
    text.split('•')
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .collect()
}

fn fixed_duration(renderer: &Value) -> i64 {
    if let Some(cols) = renderer.get("fixedColumns").and_then(|v| v.as_array()) {
        for col in cols {
            for key in [
                "/musicResponsiveListItemFixedColumnRenderer/text",
                "/musicResponsiveListItemFixedColumnRenderer/accessibility/musicResponsiveListItemFixedColumnRenderer/accessibilityData/label",
            ] {
                if let Some(node) = col.pointer(key) {
                    let d = parse_duration_text(&text_of(node));
                    if d > 0 {
                        return d;
                    }
                }
            }
        }
    }
    0
}

fn watch_url(video_id: &str) -> String {
    format!("https://music.youtube.com/watch?v={video_id}")
}

fn search_url(query: &str) -> String {
    format!("https://music.youtube.com/search?q={}", encode(query))
}

fn track_from_video(
    video_id: &str,
    title: &str,
    artist: &str,
    album: &str,
    duration_ms: i64,
    artwork_url: Option<String>,
) -> Option<Track> {
    if video_id.is_empty() || title.trim().is_empty() {
        return None;
    }
    Some(Track {
        id: format!("youtube:{video_id}"),
        provider: "youtube".to_string(),
        title: title.trim().to_string(),
        artist: if artist.trim().is_empty() {
            "YouTube Music".to_string()
        } else {
            artist.trim().to_string()
        },
        album: album.trim().to_string(),
        album_id: None,
        artist_id: None,
        duration_ms,
        artwork_url,
        artwork_path: None,
        local_path: None,
        spotify_id: None,
        youtube_id: Some(video_id.to_string()),
        preview_url: None,
        external_url: Some(watch_url(video_id)),
        explicit: false,
        year: None,
        track_no: None,
        added_at: None,
    })
}

fn album_object(
    browse_id: &str,
    title: &str,
    artist: &str,
    year: Option<String>,
    artwork_url: Option<String>,
) -> Album {
    let query = format!("{title} {artist}");
    Album {
        id: format!("youtube:album:{browse_id}"),
        provider: "youtube".to_string(),
        title: title.to_string(),
        artist: artist.to_string(),
        artist_id: None,
        artwork_url,
        artwork_path: None,
        year,
        track_count: 0,
        external_url: Some(search_url(&query)),
        added_at: None,
    }
}

fn artist_object(
    browse_id: &str,
    name: &str,
    subtitle: Option<String>,
    artwork_url: Option<String>,
) -> Artist {
    Artist {
        id: format!("youtube:artist:{browse_id}"),
        provider: "youtube".to_string(),
        name: name.to_string(),
        subtitle: subtitle.or_else(|| Some("Artist".to_string())),
        artwork_url,
        artwork_path: None,
        external_url: Some(search_url(name)),
    }
}

fn playlist_object(
    browse_id: &str,
    title: &str,
    owner: Option<String>,
    artwork_url: Option<String>,
) -> Playlist {
    Playlist {
        id: format!("youtube:playlist:{browse_id}"),
        provider: "youtube".to_string(),
        name: title.to_string(),
        description: None,
        owner,
        track_count: 0,
        artwork_url,
        artwork_path: None,
        external_url: Some(search_url(title)),
        updated_at: None,
    }
}

/// Picks a meaningful artist string out of a "Song • Artist • Album" subtitle.
fn artist_from_subtitle(subtitle: &str) -> String {
    let parts = split_subtitle(subtitle);
    if parts.len() >= 2 {
        let head = parts[0].to_ascii_lowercase();
        let known = [
            "song",
            "video",
            "episode",
            "single",
            "album",
            "ep",
            "artist",
            "playlist",
            "mix",
            "podcast",
            "music video",
            "live",
            "performance",
        ];
        if known.iter().any(|k| head == *k) {
            return parts[1].clone();
        }
    }
    parts.first().cloned().unwrap_or_default()
}

fn looks_like_artist_subtitle(text: &str) -> bool {
    let trimmed = text.trim();
    if trimmed.is_empty() || trimmed.contains('•') {
        return false;
    }
    let lower = trimmed.to_ascii_lowercase();
    if lower.contains(" plays")
        || lower.contains(" views")
        || lower.contains("monthly audience")
        || lower.contains("subscribers")
    {
        return false;
    }
    if parse_duration_text(trimmed) > 0 {
        return false;
    }
    true
}

enum ParsedItem {
    Track(Track),
    Album(Album),
    Artist(Artist),
    Playlist(Playlist),
}

fn parse_card_shelf(card: &Value) -> Option<ParsedItem> {
    let title = opt_text(card.get("title"));
    if title.is_empty() {
        return None;
    }
    let subtitle = opt_text(card.get("subtitle"));
    let parts = split_subtitle(&subtitle);
    let type_word = parts
        .first()
        .map(|s| s.to_ascii_lowercase())
        .unwrap_or_default();
    let artwork = thumbnail_from_renderer(card);
    let page_type = {
        let mut found = String::new();
        let mut stack = vec![card];
        let mut guard = 0;
        while let Some(node) = stack.pop() {
            guard += 1;
            if guard > 400 {
                break;
            }
            if let Some(p) = node
                .pointer("/browseEndpointContextSupportedConfigs/browseEndpointContextMusicConfig/pageType")
                .and_then(|p| p.as_str())
            {
                if p.contains("ALBUM") || p.contains("ARTIST") || p.contains("PLAYLIST") {
                    found = p.to_string();
                    break;
                }
            }
            if let Some(obj) = node.as_object() {
                for v in obj.values() {
                    if v.is_object() || v.is_array() {
                        stack.push(v);
                    }
                }
            } else if let Some(arr) = node.as_array() {
                for v in arr {
                    if v.is_object() || v.is_array() {
                        stack.push(v);
                    }
                }
            }
        }
        found
    };

    let mut browse_ids: Vec<String> = Vec::new();
    collect_ids(card, "browseId", &mut browse_ids, 0);
    let pick_browse = |prefixes: &[&str]| -> Option<String> {
        browse_ids
            .iter()
            .find(|id| prefixes.iter().any(|p| id.starts_with(p)))
            .cloned()
    };

    let is_album =
        page_type.contains("ALBUM") || matches!(type_word.as_str(), "album" | "single" | "ep");
    let is_artist = page_type.contains("ARTIST") || type_word == "artist";
    let is_playlist = page_type.contains("PLAYLIST") || type_word == "playlist";

    if is_album {
        let browse_id = pick_browse(&["MPRE"])?;
        let artist = if parts.len() >= 2 {
            parts[1].clone()
        } else {
            String::new()
        };
        let year = parts
            .iter()
            .skip(2)
            .find(|p| p.len() == 4 && p.chars().all(|c| c.is_ascii_digit()))
            .cloned();
        return Some(ParsedItem::Album(album_object(
            &browse_id, &title, &artist, year, artwork,
        )));
    }
    if is_artist {
        let browse_id = pick_browse(&["UC"])?;
        let subtitle = parts.get(1).cloned();
        return Some(ParsedItem::Artist(artist_object(
            &browse_id, &title, subtitle, artwork,
        )));
    }
    if is_playlist {
        let browse_id = pick_browse(&["VL", "PL"])?;
        let owner = parts.get(1).cloned();
        return Some(ParsedItem::Playlist(playlist_object(
            &browse_id, &title, owner, artwork,
        )));
    }

    let mut video_ids: Vec<String> = Vec::new();
    collect_ids(card, "videoId", &mut video_ids, 0);
    let video_id = video_ids.into_iter().next()?;
    let artist = if parts.len() >= 2 {
        parts[1].clone()
    } else {
        String::new()
    };
    Some(ParsedItem::Track(track_from_video(
        &video_id, &title, &artist, "", 0, artwork,
    )?))
}

fn parse_responsive_item(renderer: &Value) -> Option<ParsedItem> {
    let cols = flex_column_texts(renderer);
    let title = cols.first().cloned().unwrap_or_default();
    let subtitle = cols.get(1).cloned().unwrap_or_default();
    if title.is_empty() {
        return None;
    }
    let artwork = thumbnail_from_renderer(renderer);
    let video_id = renderer
        .pointer("/playlistItemData/videoId")
        .and_then(|v| v.as_str())
        .filter(|s| !s.is_empty())
        .map(|s| s.to_string());
    let browse_id = browse_id_of(renderer);
    let page_type = page_type_of(renderer);
    let parts = split_subtitle(&subtitle);
    let type_word = parts
        .first()
        .map(|s| s.to_ascii_lowercase())
        .unwrap_or_default();

    // Playable items (songs, videos, episodes) always carry playlistItemData.videoId.
    if let Some(video_id) = video_id {
        let artist = artist_from_subtitle(&subtitle);
        let album = if parts.len() >= 3
            && !parts[2].to_ascii_lowercase().contains("view")
            && parse_duration_text(&parts[2]) == 0
        {
            parts[2].clone()
        } else {
            String::new()
        };
        return Some(ParsedItem::Track(track_from_video(
            &video_id,
            &title,
            &artist,
            &album,
            fixed_duration(renderer),
            artwork,
        )?));
    }

    let browse_id = browse_id?;
    let is_album = page_type.contains("ALBUM")
        || browse_id.starts_with("MPRE")
        || matches!(type_word.as_str(), "album" | "single" | "ep");
    let is_artist =
        page_type.contains("ARTIST") || browse_id.starts_with("UC") || type_word == "artist";
    let is_playlist = page_type.contains("PLAYLIST")
        || browse_id.starts_with("VL")
        || matches!(type_word.as_str(), "playlist" | "mix");

    if is_album {
        let artist = parts.get(1).cloned().unwrap_or_default();
        let year = parts
            .iter()
            .skip(2)
            .find(|p| p.len() == 4 && p.chars().all(|c| c.is_ascii_digit()))
            .cloned();
        return Some(ParsedItem::Album(album_object(
            &browse_id, &title, &artist, year, artwork,
        )));
    }
    if is_artist {
        let subtitle = parts
            .get(1)
            .cloned()
            .filter(|s| !s.to_ascii_lowercase().contains("monthly audience"))
            .or(Some("Artist".to_string()));
        return Some(ParsedItem::Artist(artist_object(
            &browse_id, &title, subtitle, artwork,
        )));
    }
    if is_playlist {
        let owner = parts.get(1).cloned();
        return Some(ParsedItem::Playlist(playlist_object(
            &browse_id, &title, owner, artwork,
        )));
    }
    None
}

fn two_row_fields(renderer: &Value) -> (String, String, Option<String>, String, String) {
    let title = opt_text(renderer.get("title"));
    let subtitle = opt_text(renderer.get("subtitle"));
    let browse_id = browse_id_of(renderer).unwrap_or_default();
    let page_type = page_type_of(renderer);
    let artwork = thumbnail_from_renderer(renderer).unwrap_or_default();
    (title, subtitle, Some(browse_id), page_type, artwork)
}

fn parse_two_row(renderer: &Value) -> Option<ParsedItem> {
    let (title, subtitle, browse_id, page_type, artwork) = two_row_fields(renderer);
    let browse_id = browse_id?;
    if title.is_empty() || browse_id.is_empty() {
        return None;
    }
    let parts = split_subtitle(&subtitle);
    let artwork = if artwork.is_empty() {
        None
    } else {
        Some(artwork)
    };
    let type_word = parts
        .first()
        .map(|s| s.to_ascii_lowercase())
        .unwrap_or_default();
    if page_type.contains("ARTIST") || browse_id.starts_with("UC") || type_word == "artist" {
        return Some(ParsedItem::Artist(artist_object(
            &browse_id,
            &title,
            parts.get(1).cloned(),
            artwork,
        )));
    }
    if page_type.contains("ALBUM")
        || browse_id.starts_with("MPRE")
        || matches!(type_word.as_str(), "album" | "single" | "ep")
    {
        let artist = parts.get(1).cloned().unwrap_or_default();
        let year = parts
            .iter()
            .skip(2)
            .find(|p| p.len() == 4 && p.chars().all(|c| c.is_ascii_digit()))
            .cloned();
        return Some(ParsedItem::Album(album_object(
            &browse_id, &title, &artist, year, artwork,
        )));
    }
    if page_type.contains("PLAYLIST") || browse_id.starts_with("VL") || type_word == "playlist" {
        return Some(ParsedItem::Playlist(playlist_object(
            &browse_id,
            &title,
            parts.get(1).cloned(),
            artwork,
        )));
    }
    None
}

struct SearchAccumulator {
    results: SearchResults,
}

impl SearchAccumulator {
    fn new() -> Self {
        Self {
            results: SearchResults::default(),
        }
    }

    fn push(&mut self, item: ParsedItem) {
        match item {
            ParsedItem::Track(track) => {
                if !self.results.tracks.iter().any(|t| t.id == track.id) {
                    self.results.tracks.push(track);
                }
            }
            ParsedItem::Album(album) => {
                if !self.results.albums.iter().any(|a| a.id == album.id) {
                    self.results.albums.push(album);
                }
            }
            ParsedItem::Artist(artist) => {
                if !self.results.artists.iter().any(|a| a.id == artist.id) {
                    self.results.artists.push(artist);
                }
            }
            ParsedItem::Playlist(playlist) => {
                if !self.results.playlists.iter().any(|p| p.id == playlist.id) {
                    self.results.playlists.push(playlist);
                }
            }
        }
    }
}

pub async fn search(state: &AppState, query: &str) -> Result<SearchResults, String> {
    let trimmed = query.trim();
    if trimmed.is_empty() {
        return Ok(SearchResults::default());
    }
    let body = json!({
        "context": context(),
        "query": trimmed
    });
    let value = post(state, "search", body).await?;
    let mut acc = SearchAccumulator::new();

    let mut cards: Vec<&Value> = Vec::new();
    collect_renderers(&value, "musicCardShelfRenderer", &mut cards, 0);
    for card in cards {
        if let Some(item) = parse_card_shelf(card) {
            acc.push(item);
        }
    }

    // Secondary contents inside a top-result card (related results) use the
    // same responsive list renderer; duplicate IDs are filtered.
    let mut responsive: Vec<&Value> = Vec::new();
    collect_renderers(
        &value,
        "musicResponsiveListItemRenderer",
        &mut responsive,
        0,
    );
    for renderer in responsive {
        if let Some(item) = parse_responsive_item(renderer) {
            acc.push(item);
        }
    }

    Ok(acc.results)
}

// ---------------------------------------------------------------------------
// Browse: albums, playlists and artists
// ---------------------------------------------------------------------------

struct Header {
    title: String,
    subtitle: String,
    description: Option<String>,
    thumbnail: Option<String>,
    artist: Option<String>,
}

fn header_from_value(header: &Value) -> Header {
    let title = opt_text(header.get("title"));
    let subtitle = opt_text(header.get("subtitle"));
    let mut description = header
        .pointer("/description/musicDescriptionShelfRenderer/description")
        .map(text_of)
        .unwrap_or_default();
    if description.is_empty() {
        description = header
            .get("description")
            .and_then(|d| {
                let t = text_of(d);
                if t.is_empty() {
                    None
                } else {
                    Some(t)
                }
            })
            .unwrap_or_default();
    }
    let mut thumbnail = thumbnail_from_renderer(header);
    if thumbnail.is_none() {
        thumbnail = header
            .pointer("/thumbnail/croppedSquareThumbnailRenderer/thumbnail")
            .and_then(last_thumbnail_url);
    }
    let strapline = opt_text(header.get("straplineTextOne"));
    let artist = if strapline.is_empty() {
        None
    } else {
        Some(strapline)
    };
    Header {
        title,
        subtitle,
        description: if description.is_empty() {
            None
        } else {
            Some(description)
        },
        thumbnail,
        artist,
    }
}

fn extract_collection_header(value: &Value, artist_page: bool) -> Option<Header> {
    let mut responsive: Vec<&Value> = Vec::new();
    collect_renderers(value, "musicResponsiveHeaderRenderer", &mut responsive, 0);
    if let Some(header) = responsive.first() {
        return Some(header_from_value(header));
    }
    let mut detail: Vec<&Value> = Vec::new();
    collect_renderers(value, "musicDetailHeaderRenderer", &mut detail, 0);
    if let Some(header) = detail.first() {
        return Some(header_from_value(header));
    }
    if artist_page {
        let mut immersive: Vec<&Value> = Vec::new();
        collect_renderers(value, "musicImmersiveHeaderRenderer", &mut immersive, 0);
        if let Some(header) = immersive.first() {
            let mut parsed = header_from_value(header);
            if parsed.artist.is_none() {
                parsed.artist = Some(parsed.title.clone());
            }
            return Some(parsed);
        }
    }
    None
}

fn four_digit_year(parts: &[String]) -> Option<String> {
    parts
        .iter()
        .find(|p| p.trim().len() == 4 && p.trim().chars().all(|c| c.is_ascii_digit()))
        .map(|p| p.trim().to_string())
}

/// Turns a responsive list row inside a browse page into a playable track.
fn track_from_browse_row(
    renderer: &Value,
    kind: &str,
    fallback_artist: &str,
    fallback_album: &str,
    fallback_artwork: Option<&str>,
) -> Option<Track> {
    let video_id = renderer
        .pointer("/playlistItemData/videoId")
        .and_then(|v| v.as_str())
        .filter(|s| !s.is_empty())
        .or_else(|| {
            renderer
                .pointer("/navigationEndpoint/watchEndpoint/videoId")
                .and_then(|v| v.as_str())
                .filter(|s| !s.is_empty())
        })?;
    let cols = flex_column_texts(renderer);
    let title = cols.first().cloned().unwrap_or_default();
    if title.is_empty() {
        return None;
    }
    let raw_second = cols.get(1).cloned().unwrap_or_default();
    let mut artist = String::new();
    if kind == "playlist" {
        artist = artist_from_subtitle(&raw_second);
    } else if looks_like_artist_subtitle(&raw_second) {
        artist = raw_second.trim().to_string();
    }
    if artist.trim().is_empty() {
        artist = fallback_artist.trim().to_string();
    }
    let artwork =
        thumbnail_from_renderer(renderer).or_else(|| fallback_artwork.map(|s| s.to_string()));
    track_from_video(
        video_id,
        &title,
        &artist,
        fallback_album,
        fixed_duration(renderer),
        artwork,
    )
}

pub fn decode_youtube_collection(id: &str) -> Option<(&str, &str)> {
    let rest = id.strip_prefix("youtube:")?;
    let (kind, browse_id) = rest.split_once(':')?;
    let kind = match kind {
        "album" => "album",
        "artist" => "artist",
        "playlist" => "playlist",
        _ => return None,
    };
    if browse_id.is_empty() {
        return None;
    }
    Some((kind, browse_id))
}

pub async fn browse(
    state: &AppState,
    kind: &str,
    browse_id: &str,
) -> Result<CollectionDetail, String> {
    let body = json!({
        "context": context(),
        "browseId": browse_id
    });
    let value = post(state, "browse", body).await?;

    if kind == "artist" {
        return browse_artist(browse_id, &value).await;
    }

    let header = extract_collection_header(&value, false);
    let mut responsive: Vec<&Value> = Vec::new();
    collect_renderers(
        &value,
        "musicResponsiveListItemRenderer",
        &mut responsive,
        0,
    );

    if kind == "album" {
        let header = header
            .ok_or_else(|| "YouTube Music returned an album page without a header.".to_string())?;
        let title = if header.title.is_empty() {
            "Unknown album".to_string()
        } else {
            header.title.clone()
        };
        let artist = header.artist.clone().unwrap_or_default();
        let parts = split_subtitle(&header.subtitle);
        let year = four_digit_year(&parts);
        let mut tracks: Vec<Track> = Vec::new();
        for renderer in responsive {
            if let Some(track) = track_from_browse_row(
                renderer,
                "album",
                &artist,
                &title,
                header.thumbnail.as_deref(),
            ) {
                if !tracks.iter().any(|t| t.id == track.id) {
                    tracks.push(track);
                }
            }
        }
        let subtitle = format!(
            "Album · {} · {} · {} {}",
            if artist.is_empty() {
                "YouTube Music"
            } else {
                &artist
            },
            year.clone().unwrap_or_else(|| "Unknown year".to_string()),
            tracks.len(),
            if tracks.len() == 1 { "song" } else { "songs" }
        );
        let notice = if tracks.is_empty() {
            Some("YouTube Music did not return any playable tracks for this album.".to_string())
        } else {
            None
        };
        return Ok(CollectionDetail {
            id: format!("youtube:album:{browse_id}"),
            kind: "album".to_string(),
            provider: "youtube".to_string(),
            title: title.clone(),
            subtitle: Some(subtitle),
            description: header.description,
            artwork_url: header.thumbnail,
            artwork_path: None,
            tracks,
            albums: Vec::new(),
            external_url: Some(search_url(&format!("{title} {artist}"))),
            notice,
            editable: false,
        });
    }

    // Playlist page
    let header = header
        .ok_or_else(|| "YouTube Music returned a playlist page without a header.".to_string())?;
    let title = if header.title.is_empty() {
        "Unknown playlist".to_string()
    } else {
        header.title.clone()
    };
    let owner = header.artist.clone();
    let mut tracks: Vec<Track> = Vec::new();
    for renderer in responsive {
        let fallback_artist = header.artist.as_deref().unwrap_or("");
        if let Some(track) = track_from_browse_row(
            renderer,
            "playlist",
            fallback_artist,
            "",
            header.thumbnail.as_deref(),
        ) {
            if !tracks.iter().any(|t| t.id == track.id) {
                tracks.push(track);
            }
        }
    }
    let subtitle = format!(
        "Playlist · {} · {} {}",
        owner.clone().unwrap_or_else(|| "YouTube Music".to_string()),
        tracks.len(),
        if tracks.len() == 1 { "song" } else { "songs" }
    );
    let notice = if tracks.is_empty() {
        Some("YouTube Music did not return any playable tracks for this playlist.".to_string())
    } else {
        None
    };
    Ok(CollectionDetail {
        id: format!("youtube:playlist:{browse_id}"),
        kind: "playlist".to_string(),
        provider: "youtube".to_string(),
        title: title.clone(),
        subtitle: Some(subtitle),
        description: header.description,
        artwork_url: header.thumbnail,
        artwork_path: None,
        tracks,
        albums: Vec::new(),
        external_url: Some(search_url(&title)),
        notice,
        editable: false,
    })
}

async fn browse_artist(browse_id: &str, value: &Value) -> Result<CollectionDetail, String> {
    let header = extract_collection_header(value, true)
        .ok_or_else(|| "YouTube Music returned an artist page without a header.".to_string())?;
    let name = if header.title.is_empty() {
        "Unknown artist".to_string()
    } else {
        header.title.clone()
    };
    let artist_id = format!("youtube:artist:{browse_id}");

    let mut responsive: Vec<&Value> = Vec::new();
    collect_renderers(value, "musicResponsiveListItemRenderer", &mut responsive, 0);
    let mut tracks: Vec<Track> = Vec::new();
    for renderer in responsive {
        if let Some(track) =
            track_from_browse_row(renderer, "artist", &name, "", header.thumbnail.as_deref())
        {
            if !tracks.iter().any(|t| t.id == track.id) {
                tracks.push(track);
            }
        }
    }

    let mut two_rows: Vec<&Value> = Vec::new();
    collect_renderers(value, "musicTwoRowItemRenderer", &mut two_rows, 0);
    let mut albums: Vec<Album> = Vec::new();
    for renderer in two_rows {
        let (title, subtitle, browse, page_type, artwork) = two_row_fields(renderer);
        let Some(item_browse) = browse else { continue };
        if title.is_empty() || item_browse.is_empty() {
            continue;
        }
        let parts = split_subtitle(&subtitle);
        let is_album = page_type.contains("ALBUM")
            || item_browse.starts_with("MPRE")
            || matches!(
                parts.first().map(|s| s.to_ascii_lowercase()).as_deref(),
                Some("album") | Some("single") | Some("ep")
            );
        if !is_album {
            continue;
        }
        let album_id = format!("youtube:album:{item_browse}");
        if albums.iter().any(|a| a.id == album_id) {
            continue;
        }
        let year = four_digit_year(&parts);
        let mut album = album_object(
            &item_browse,
            &title,
            &name,
            year,
            if artwork.is_empty() {
                None
            } else {
                Some(artwork)
            },
        );
        album.artist_id = Some(artist_id.clone());
        albums.push(album);
    }

    let subtitle = if header.subtitle.is_empty() {
        "Artist · YouTube Music".to_string()
    } else {
        format!("Artist · {}", header.subtitle.replace('•', "·"))
    };
    let mut albums = albums;
    albums.truncate(24);
    Ok(CollectionDetail {
        id: artist_id,
        kind: "artist".to_string(),
        provider: "youtube".to_string(),
        title: name.clone(),
        subtitle: Some(subtitle),
        description: header.description,
        artwork_url: header.thumbnail.clone(),
        artwork_path: None,
        tracks,
        albums,
        external_url: Some(search_url(&name)),
        notice: None,
        editable: false,
    })
}
