use std::time::Duration;

use base64::Engine;
use rand::distributions::Alphanumeric;
use rand::Rng;
use reqwest::{Method, StatusCode};
use rusqlite::params;
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpListener;
use url::form_urlencoded;

use crate::db;
use crate::models::{
    now_ms, Album, Artist, CollectionDetail, Playlist, SpotifyLibrary, SpotifyProfile,
    SpotifyStatus, Track,
};
use crate::state::AppState;

const AUTHORIZE_URL: &str = "https://accounts.spotify.com/authorize";
const TOKEN_URL: &str = "https://accounts.spotify.com/api/token";
const API_BASE: &str = "https://api.spotify.com/v1";
const REDIRECT_PORT: u16 = 8888;

pub const REDIRECT_URI: &str = "http://127.0.0.1:8888/callback";

const SCOPES: &str = "user-read-private user-read-email user-library-read user-library-modify \
playlist-read-private playlist-read-collaborative playlist-modify-public playlist-modify-private \
user-follow-read user-follow-modify user-read-recently-played";

const KEY_ACCESS: &str = "spotify_access_token";
const KEY_REFRESH: &str = "spotify_refresh_token";
const KEY_EXPIRES: &str = "spotify_expires_at";
const KEY_USER: &str = "spotify_user_json";

fn encode(value: &str) -> String {
    form_urlencoded::byte_serialize(value.as_bytes()).collect()
}

fn random_string(len: usize) -> String {
    let mut rng = rand::thread_rng();
    (0..len).map(|_| rng.sample(Alphanumeric) as char).collect()
}

fn pkce_challenge(verifier: &str) -> String {
    let digest = Sha256::digest(verifier.as_bytes());
    base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(digest)
}

fn read_client_id(state: &AppState) -> Result<String, String> {
    let conn = state.db()?;
    let settings = crate::settings::load_settings(&conn);
    let client_id = settings.spotify_client_id.trim().to_string();
    if client_id.is_empty() {
        return Err(
            "Add your Spotify Client ID in Settings first. See the setup steps there.".to_string(),
        );
    }
    Ok(client_id)
}

pub fn clear_tokens(state: &AppState) -> Result<(), String> {
    let conn = state.db()?;
    for key in [KEY_ACCESS, KEY_REFRESH, KEY_EXPIRES, KEY_USER] {
        db::delete_secret(&conn, key).map_err(|e| e.to_string())?;
    }
    Ok(())
}

pub fn is_connected(state: &AppState) -> bool {
    state
        .db()
        .ok()
        .and_then(|conn| db::get_secret(&conn, KEY_REFRESH))
        .map(|v| !v.is_empty())
        .unwrap_or(false)
}

fn save_tokens(
    state: &AppState,
    access_token: &str,
    refresh_token: Option<&str>,
    expires_in: i64,
) -> Result<(), String> {
    let conn = state.db()?;
    db::set_secret(&conn, KEY_ACCESS, access_token).map_err(|e| e.to_string())?;
    if let Some(refresh) = refresh_token {
        if !refresh.is_empty() {
            db::set_secret(&conn, KEY_REFRESH, refresh).map_err(|e| e.to_string())?;
        }
    }
    let expires_at = now_ms() + expires_in.max(60) * 1000;
    db::set_secret(&conn, KEY_EXPIRES, &expires_at.to_string()).map_err(|e| e.to_string())?;
    Ok(())
}

fn read_token_state(
    state: &AppState,
) -> Result<(Option<String>, Option<String>, i64, String), String> {
    let conn = state.db()?;
    let settings = crate::settings::load_settings(&conn);
    Ok((
        db::get_secret(&conn, KEY_ACCESS),
        db::get_secret(&conn, KEY_REFRESH),
        db::get_secret(&conn, KEY_EXPIRES)
            .and_then(|v| v.parse::<i64>().ok())
            .unwrap_or(0),
        settings.spotify_client_id,
    ))
}

async fn access_token(state: &AppState, force_refresh: bool) -> Result<String, String> {
    let (initial_access, initial_refresh, initial_expires, _) = read_token_state(state)?;
    if initial_refresh
        .as_deref()
        .map(|v| v.is_empty())
        .unwrap_or(true)
    {
        return Err(
            "Spotify is not connected. Add your Client ID and connect in Settings.".to_string(),
        );
    }
    if !force_refresh {
        if let Some(token) = initial_access.as_ref().filter(|v| !v.is_empty()) {
            if initial_expires > now_ms() + 60_000 {
                return Ok(token.clone());
            }
        }
    }

    // Spotify can rotate refresh tokens, so only one refresh request may run at
    // a time across parallel API calls. Other callers wait, then reuse the new token.
    let _refresh_guard = state.refresh_lock.lock().await;
    let (access, refresh, expires_at, client_id) = read_token_state(state)?;
    let refresh = refresh.filter(|v| !v.is_empty()).ok_or_else(|| {
        "Spotify is not connected. Add your Client ID and connect in Settings.".to_string()
    })?;
    if let Some(token) = access.as_ref().filter(|v| !v.is_empty()) {
        // Another call finished a refresh while this one waited for the lock.
        if expires_at > now_ms() + 60_000
            && (!force_refresh || Some(token) != initial_access.as_ref())
        {
            return Ok(token.clone());
        }
    }
    if client_id.trim().is_empty() {
        return Err(
            "Your Spotify Client ID is missing. Add it in Settings and connect again.".to_string(),
        );
    }
    let body = form_urlencoded::Serializer::new(String::new())
        .append_pair("grant_type", "refresh_token")
        .append_pair("refresh_token", &refresh)
        .append_pair("client_id", client_id.trim())
        .finish();
    let response = state
        .http
        .post(TOKEN_URL)
        .header("Content-Type", "application/x-www-form-urlencoded")
        .body(body)
        .send()
        .await
        .map_err(|e| format!("Could not reach Spotify to refresh the session: {e}"))?;
    let status = response.status();
    let text = response.text().await.unwrap_or_default();
    if !status.is_success() {
        let code = serde_json::from_str::<Value>(&text)
            .ok()
            .and_then(|v| {
                v.get("error")
                    .and_then(|e| e.as_str())
                    .map(|s| s.to_string())
            })
            .unwrap_or_default();
        if status == StatusCode::BAD_REQUEST
            || status == StatusCode::UNAUTHORIZED
            || code == "invalid_grant"
        {
            let _ = clear_tokens(state);
            return Err(
                "Spotify session expired or was revoked. Connect your account again in Settings."
                    .to_string(),
            );
        }
        return Err(format!("Spotify token refresh failed ({status}). {text}"));
    }
    let value: Value = serde_json::from_str(&text)
        .map_err(|e| format!("Spotify returned an invalid token response: {e}"))?;
    let new_access = value
        .get("access_token")
        .and_then(|v| v.as_str())
        .ok_or_else(|| "Spotify token response did not include an access token.".to_string())?;
    let new_refresh = value.get("refresh_token").and_then(|v| v.as_str());
    let expires_in = value
        .get("expires_in")
        .and_then(|v| v.as_i64())
        .unwrap_or(3600);
    save_tokens(state, new_access, new_refresh, expires_in)?;
    Ok(new_access.to_string())
}

fn spotify_error(status: StatusCode, body: &str) -> String {
    let parsed = serde_json::from_str::<Value>(body).ok();
    let message = parsed
        .as_ref()
        .and_then(|v| v.pointer("/error/message").and_then(|m| m.as_str()))
        .unwrap_or("")
        .trim()
        .to_string();
    let suffix = if message.is_empty() {
        String::new()
    } else {
        format!(" {message}")
    };
    match status.as_u16() {
        401 => "Spotify session expired. Connect your account again in Settings.".to_string(),
        403 => format!(
            "Spotify refused this request (403).{suffix} Development-mode apps can search 10 items per type, read playlists only when the account owns or collaborates on them, and need Premium on the app owner's account."
        ),
        404 => format!("Spotify could not find that item (404).{suffix}"),
        429 => format!(
            "Spotify's rate limit or development-mode quota was reached (429). Wait a few minutes and try again.{suffix}"
        ),
        _ => format!("Spotify request failed ({}).{suffix}", status.as_u16()),
    }
}

async fn api_request(
    state: &AppState,
    method: Method,
    path_and_query: &str,
    body: Option<Value>,
) -> Result<Value, String> {
    let url = format!("{API_BASE}{path_and_query}");
    let mut attempt = 0;
    loop {
        let token = access_token(state, attempt > 0).await?;
        let mut request = state
            .http
            .request(method.clone(), &url)
            .bearer_auth(&token)
            .header("Accept", "application/json");
        if let Some(payload) = body.as_ref() {
            request = request.json(payload);
        }
        let response = request
            .send()
            .await
            .map_err(|e| format!("Could not reach Spotify: {e}"))?;
        let status = response.status();
        if status == StatusCode::UNAUTHORIZED && attempt == 0 {
            attempt += 1;
            continue;
        }
        let text = response.text().await.unwrap_or_default();
        if status.is_success() {
            if text.trim().is_empty() {
                return Ok(Value::Null);
            }
            return serde_json::from_str(&text)
                .map_err(|e| format!("Spotify returned an invalid response: {e}"));
        }
        return Err(spotify_error(status, &text));
    }
}

async fn api_get(state: &AppState, path_and_query: &str) -> Result<Value, String> {
    api_request(state, Method::GET, path_and_query, None).await
}

pub async fn get_profile(state: &AppState) -> Result<SpotifyProfile, String> {
    let value = api_get(state, "/me").await?;
    let profile = SpotifyProfile {
        id: value
            .get("id")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .to_string(),
        display_name: value
            .get("display_name")
            .and_then(|v| v.as_str())
            .filter(|s| !s.is_empty())
            .unwrap_or("Spotify user")
            .to_string(),
        image_url: image_url(&value),
    };
    if let Ok(conn) = state.db() {
        let _ = db::set_secret(
            &conn,
            KEY_USER,
            &serde_json::to_string(&profile).unwrap_or_default(),
        );
    }
    Ok(profile)
}

pub async fn status(state: &AppState) -> SpotifyStatus {
    if !is_connected(state) {
        return SpotifyStatus {
            connected: false,
            profile: None,
            error: None,
        };
    }
    match get_profile(state).await {
        Ok(profile) => SpotifyStatus {
            connected: true,
            profile: Some(profile),
            error: None,
        },
        Err(error) => SpotifyStatus {
            connected: is_connected(state),
            profile: None,
            error: Some(error),
        },
    }
}

fn open_browser(url: &str) -> Result<(), String> {
    #[cfg(target_os = "windows")]
    {
        std::process::Command::new("rundll32")
            .args(["url.dll,FileProtocolHandler", url])
            .spawn()
            .map_err(|e| format!("Could not open the default browser: {e}"))?;
        Ok(())
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = url;
        Err("Spotify sign-in is implemented for Windows.".to_string())
    }
}

fn callback_page(title: &str, message: &str) -> String {
    format!(
        "<!doctype html><html><head><meta charset=\"utf-8\"><title>{title}</title>\
         <style>body{{font-family:Segoe UI,sans-serif;background:#121212;color:#fff;display:flex;\
         align-items:center;justify-content:center;height:100vh;margin:0}}main{{max-width:520px;\
         padding:40px;text-align:center}}h1{{color:#1ed760;font-size:26px}}p{{color:#b3b3b3;line-height:1.6}}\
         </style></head><body><main><h1>{title}</h1><p>{message}</p>\
         <p>You can close this tab and return to Square Desktop.</p></main></body></html>"
    )
}

/// Runs Authorization Code + PKCE with a loopback redirect listener.
pub async fn connect(state: &AppState, client_id_input: &str) -> Result<SpotifyProfile, String> {
    let client_id = client_id_input.trim();
    if client_id.is_empty() {
        return Err("Enter your Spotify Client ID first.".to_string());
    }
    // Persist the Client ID before opening the browser.
    {
        let conn = state.db()?;
        let mut settings = crate::settings::load_settings(&conn);
        settings.spotify_client_id = client_id.to_string();
        crate::settings::save_settings(&conn, &settings)?;
    }

    let listener = TcpListener::bind(("127.0.0.1", REDIRECT_PORT))
        .await
        .map_err(|_| {
            format!("Port {REDIRECT_PORT} is already in use. Close the app using it and try again.")
        })?;
    let verifier = random_string(64);
    let challenge = pkce_challenge(&verifier);
    let oauth_state = random_string(24);

    let auth_url = format!(
        "{AUTHORIZE_URL}?client_id={}&response_type=code&redirect_uri={}&scope={}&code_challenge_method=S256&code_challenge={}&state={}",
        encode(client_id),
        encode(REDIRECT_URI),
        encode(SCOPES),
        encode(&challenge),
        encode(&oauth_state)
    );
    open_browser(&auth_url)?;

    let accepted = tokio::time::timeout(Duration::from_secs(180), async {
        loop {
            let (mut stream, _) = listener.accept().await.map_err(|e| format!("Local sign-in listener failed: {e}"))?;
            let mut buffer = vec![0u8; 16_384];
            let read = stream.read(&mut buffer).await.unwrap_or(0);
            let request = String::from_utf8_lossy(&buffer[..read]);
            let first_line = request.lines().next().unwrap_or("");
            let target = first_line.split_whitespace().nth(1).unwrap_or("");
            if !target.starts_with("/callback") {
                let _ = stream
                    .write_all(b"HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\nConnection: close\r\n\r\n")
                    .await;
                let _ = stream.shutdown().await;
                continue;
            }
            let query = target.split_once('?').map(|(_, q)| q).unwrap_or("");
            let mut code: Option<String> = None;
            let mut error: Option<String> = None;
            let mut returned_state: Option<String> = None;
            for (key, value) in form_urlencoded::parse(query.as_bytes()) {
                match key.as_ref() {
                    "code" => code = Some(value.into_owned()),
                    "error" => error = Some(value.into_owned()),
                    "state" => returned_state = Some(value.into_owned()),
                    _ => {}
                }
            }
            let ok = error.is_none() && code.is_some() && returned_state.as_deref() == Some(oauth_state.as_str());
            let (title, message) = if ok {
                ("Square Desktop is connected", "Spotify authorization was approved.")
            } else if error.is_some() {
                ("Spotify authorization was not completed", "The authorization request was cancelled or denied.")
            } else {
                ("Spotify authorization failed", "The sign-in response was not valid for this request.")
            };
            let page = callback_page(title, message);
            let response = format!(
                "HTTP/1.1 200 OK\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
                page.len(),
                page
            );
            let _ = stream.write_all(response.as_bytes()).await;
            let _ = stream.shutdown().await;
            return Ok::<(Option<String>, Option<String>, Option<String>), String>((code, error, returned_state));
        }
    })
    .await
    .map_err(|_| "Spotify sign-in timed out after 3 minutes. Try again.".to_string())??;

    let (code, error, returned_state) = accepted;
    if let Some(err) = error {
        return Err(format!("Spotify authorization was denied: {err}"));
    }
    if returned_state.as_deref() != Some(oauth_state.as_str()) {
        return Err(
            "Spotify sign-in response did not match this request (state mismatch).".to_string(),
        );
    }
    let code = code.ok_or_else(|| "Spotify did not return an authorization code.".to_string())?;

    let body = form_urlencoded::Serializer::new(String::new())
        .append_pair("grant_type", "authorization_code")
        .append_pair("code", &code)
        .append_pair("redirect_uri", REDIRECT_URI)
        .append_pair("client_id", client_id)
        .append_pair("code_verifier", &verifier)
        .finish();
    let response = state
        .http
        .post(TOKEN_URL)
        .header("Content-Type", "application/x-www-form-urlencoded")
        .body(body)
        .send()
        .await
        .map_err(|e| format!("Could not reach Spotify to finish sign-in: {e}"))?;
    let status_code = response.status();
    let text = response.text().await.unwrap_or_default();
    if !status_code.is_success() {
        let description = serde_json::from_str::<Value>(&text)
            .ok()
            .and_then(|v| {
                v.get("error_description")
                    .or_else(|| v.get("error"))
                    .and_then(|e| e.as_str())
                    .map(|s| s.to_string())
            })
            .unwrap_or_else(|| text.clone());
        return Err(format!(
            "Spotify sign-in failed ({status_code}): {description}"
        ));
    }
    let value: Value = serde_json::from_str(&text)
        .map_err(|e| format!("Spotify returned an invalid token response: {e}"))?;
    let access = value
        .get("access_token")
        .and_then(|v| v.as_str())
        .ok_or_else(|| "Spotify token response did not include an access token.".to_string())?;
    let refresh = value.get("refresh_token").and_then(|v| v.as_str());
    let expires_in = value
        .get("expires_in")
        .and_then(|v| v.as_i64())
        .unwrap_or(3600);
    save_tokens(state, access, refresh, expires_in)?;
    get_profile(state).await
}

// ---------------------------------------------------------------------------
// JSON mapping
// ---------------------------------------------------------------------------

fn image_url(value: &Value) -> Option<String> {
    value
        .get("images")
        .and_then(|v| v.as_array())
        .and_then(|arr| arr.first())
        .and_then(|img| img.get("url"))
        .and_then(|u| u.as_str())
        .map(|s| s.to_string())
}

fn names_of(value: &Value, key: &str) -> Vec<(String, Option<String>)> {
    value
        .get(key)
        .and_then(|v| v.as_array())
        .map(|arr| {
            arr.iter()
                .filter_map(|a| {
                    let name = a.get("name").and_then(|n| n.as_str())?.to_string();
                    let id = a.get("id").and_then(|i| i.as_str()).map(|s| s.to_string());
                    Some((name, id))
                })
                .collect()
        })
        .unwrap_or_default()
}

fn external_url(value: &Value) -> Option<String> {
    value
        .get("external_urls")
        .and_then(|e| e.get("spotify"))
        .and_then(|u| u.as_str())
        .map(|s| s.to_string())
}

pub fn parse_track(value: &Value) -> Option<Track> {
    let kind = value
        .get("type")
        .and_then(|v| v.as_str())
        .unwrap_or("track");
    if kind != "track" {
        return None;
    }
    if value
        .get("is_local")
        .and_then(|v| v.as_bool())
        .unwrap_or(false)
    {
        return None;
    }
    let id = value
        .get("id")
        .and_then(|v| v.as_str())
        .filter(|s| !s.is_empty())?;
    let artists = names_of(value, "artists");
    let artist = if artists.is_empty() {
        "Unknown Artist".to_string()
    } else {
        artists
            .iter()
            .map(|(name, _)| name.as_str())
            .collect::<Vec<_>>()
            .join(", ")
    };
    let album_obj = value.get("album");
    let album_name = album_obj
        .and_then(|a| a.get("name"))
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_string();
    let album_id = album_obj
        .and_then(|a| a.get("id"))
        .and_then(|v| v.as_str())
        .filter(|s| !s.is_empty())
        .map(|s| format!("spotify:{s}"));
    let album_image = album_obj.and_then(image_url);
    let year = album_obj
        .and_then(|a| a.get("release_date"))
        .and_then(|v| v.as_str())
        .map(|d| d.chars().take(4).collect::<String>());
    Some(Track {
        id: format!("spotify:{id}"),
        provider: "spotify".to_string(),
        title: value
            .get("name")
            .and_then(|v| v.as_str())
            .unwrap_or("Unknown track")
            .to_string(),
        artist,
        album: album_name,
        album_id,
        artist_id: artists
            .first()
            .and_then(|(_, aid)| aid.as_ref().map(|a| format!("spotify:{a}"))),
        duration_ms: value
            .get("duration_ms")
            .and_then(|v| v.as_i64())
            .unwrap_or(0),
        artwork_url: album_image.or_else(|| image_url(value)),
        artwork_path: None,
        local_path: None,
        spotify_id: Some(id.to_string()),
        youtube_id: None,
        preview_url: value
            .get("preview_url")
            .and_then(|v| v.as_str())
            .filter(|s| !s.is_empty())
            .map(|s| s.to_string()),
        external_url: external_url(value)
            .or_else(|| Some(format!("https://open.spotify.com/track/{id}"))),
        explicit: value
            .get("explicit")
            .and_then(|v| v.as_bool())
            .unwrap_or(false),
        year,
        track_no: value
            .get("track_number")
            .and_then(|v| v.as_u64())
            .map(|v| v as u32),
        added_at: None,
    })
}

pub fn parse_album(value: &Value) -> Option<Album> {
    let id = value
        .get("id")
        .and_then(|v| v.as_str())
        .filter(|s| !s.is_empty())?;
    let artists = names_of(value, "artists");
    let artist = if artists.is_empty() {
        "Unknown Artist".to_string()
    } else {
        artists
            .iter()
            .map(|(name, _)| name.as_str())
            .collect::<Vec<_>>()
            .join(", ")
    };
    let year = value
        .get("release_date")
        .and_then(|v| v.as_str())
        .map(|d| d.chars().take(4).collect::<String>());
    let track_count = value
        .get("total_tracks")
        .and_then(|v| v.as_u64())
        .or_else(|| {
            value
                .get("tracks")
                .and_then(|t| t.get("total"))
                .and_then(|v| v.as_u64())
        })
        .unwrap_or(0) as u32;
    Some(Album {
        id: format!("spotify:{id}"),
        provider: "spotify".to_string(),
        title: value
            .get("name")
            .and_then(|v| v.as_str())
            .unwrap_or("Unknown album")
            .to_string(),
        artist,
        artist_id: artists
            .first()
            .and_then(|(_, aid)| aid.as_ref().map(|a| format!("spotify:{a}"))),
        artwork_url: image_url(value),
        artwork_path: None,
        year,
        track_count,
        external_url: external_url(value)
            .or_else(|| Some(format!("https://open.spotify.com/album/{id}"))),
        added_at: None,
    })
}

pub fn parse_artist(value: &Value) -> Option<Artist> {
    let id = value
        .get("id")
        .and_then(|v| v.as_str())
        .filter(|s| !s.is_empty())?;
    let name = value
        .get("name")
        .and_then(|v| v.as_str())
        .unwrap_or("Unknown artist")
        .to_string();
    Some(Artist {
        id: format!("spotify:{id}"),
        provider: "spotify".to_string(),
        name,
        subtitle: Some("Artist".to_string()),
        artwork_url: image_url(value),
        artwork_path: None,
        external_url: external_url(value)
            .or_else(|| Some(format!("https://open.spotify.com/artist/{id}"))),
    })
}

pub fn parse_playlist(value: &Value) -> Option<Playlist> {
    let id = value
        .get("id")
        .and_then(|v| v.as_str())
        .filter(|s| !s.is_empty())?;
    let track_count = value
        .get("items")
        .and_then(|t| t.get("total"))
        .and_then(|v| v.as_u64())
        .or_else(|| {
            value
                .get("tracks")
                .and_then(|t| t.get("total"))
                .and_then(|v| v.as_u64())
        })
        .unwrap_or(0) as u32;
    Some(Playlist {
        id: format!("spotify:{id}"),
        provider: "spotify".to_string(),
        name: value
            .get("name")
            .and_then(|v| v.as_str())
            .unwrap_or("Untitled playlist")
            .to_string(),
        description: value
            .get("description")
            .and_then(|v| v.as_str())
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty()),
        owner: value
            .get("owner")
            .and_then(|o| o.get("display_name").or_else(|| o.get("id")))
            .and_then(|v| v.as_str())
            .map(|s| s.to_string()),
        track_count,
        artwork_url: image_url(value),
        artwork_path: None,
        external_url: external_url(value)
            .or_else(|| Some(format!("https://open.spotify.com/playlist/{id}"))),
        updated_at: None,
    })
}

fn array_items<'a>(value: &'a Value, pointer: &str) -> &'a [Value] {
    value
        .pointer(pointer)
        .and_then(|v| v.as_array())
        .map(|v| v.as_slice())
        .unwrap_or(&[])
}

// ---------------------------------------------------------------------------
// Catalogue calls
// ---------------------------------------------------------------------------

pub async fn search(state: &AppState, query: &str) -> Result<crate::models::SearchResults, String> {
    if !is_connected(state) {
        return Err(
            "Spotify is not connected. Add your Client ID in Settings to search Spotify."
                .to_string(),
        );
    }
    let path = format!(
        "/search?q={}&type=track,album,artist,playlist&limit=10",
        encode(query.trim())
    );
    let value = api_get(state, &path).await?;
    let tracks: Vec<Track> = array_items(&value, "/tracks/items")
        .iter()
        .filter_map(parse_track)
        .collect();
    let albums: Vec<Album> = array_items(&value, "/albums/items")
        .iter()
        .filter_map(parse_album)
        .collect();
    let artists: Vec<Artist> = array_items(&value, "/artists/items")
        .iter()
        .filter_map(parse_artist)
        .collect();
    let playlists: Vec<Playlist> = array_items(&value, "/playlists/items")
        .iter()
        .filter_map(parse_playlist)
        .collect();
    Ok(crate::models::SearchResults {
        tracks,
        albums,
        artists,
        playlists,
        errors: Vec::new(),
    })
}

pub async fn library(state: &AppState) -> Result<SpotifyLibrary, String> {
    if !is_connected(state) {
        return Err("Spotify is not connected.".to_string());
    }
    let (playlists_res, albums_res, artists_res, recent_res) = tokio::join!(
        api_get(state, "/me/playlists?limit=50"),
        api_get(state, "/me/albums?limit=50"),
        api_get(state, "/me/following?type=artist&limit=50"),
        api_get(state, "/me/player/recently-played?limit=20"),
    );
    let mut result = SpotifyLibrary::default();
    let mut failures: Vec<String> = Vec::new();

    match playlists_res {
        Ok(v) => {
            result.playlists = array_items(&v, "/items")
                .iter()
                .filter_map(parse_playlist)
                .collect();
        }
        Err(e) => {
            failures.push(e.clone());
            result.warnings.push(format!("Playlists: {e}"));
        }
    }
    match albums_res {
        Ok(v) => {
            result.albums = array_items(&v, "/items")
                .iter()
                .filter_map(|entry| entry.get("album").and_then(parse_album))
                .collect();
        }
        Err(e) => {
            failures.push(e.clone());
            result.warnings.push(format!("Saved albums: {e}"));
        }
    }
    match artists_res {
        Ok(v) => {
            result.artists = array_items(&v, "/artists/items")
                .iter()
                .filter_map(parse_artist)
                .collect();
        }
        Err(e) => {
            failures.push(e.clone());
            result.warnings.push(format!("Followed artists: {e}"));
        }
    }
    match recent_res {
        Ok(v) => {
            result.recently_played = array_items(&v, "/items")
                .iter()
                .filter_map(|entry| entry.get("track").and_then(parse_track))
                .collect();
        }
        Err(e) => {
            failures.push(e.clone());
            result.warnings.push(format!("Recently played: {e}"));
        }
    }

    if result.playlists.is_empty()
        && result.albums.is_empty()
        && result.artists.is_empty()
        && result.recently_played.is_empty()
        && !failures.is_empty()
    {
        return Err(failures.remove(0));
    }
    Ok(result)
}

pub async fn sync_liked(state: &AppState) -> Result<usize, String> {
    if !is_connected(state) {
        return Err("Spotify is not connected.".to_string());
    }
    let value = api_get(state, "/me/tracks?limit=50").await?;
    let tracks: Vec<Track> = array_items(&value, "/items")
        .iter()
        .filter_map(|entry| entry.get("track").and_then(parse_track))
        .collect();
    let conn = state.db()?;
    let mut inserted = 0usize;
    for track in &tracks {
        let changed = conn
            .execute(
                "INSERT OR IGNORE INTO liked_tracks (track_id, track_json, liked_at) VALUES (?1, ?2, ?3)",
                params![track.id, track.to_json(), now_ms()],
            )
            .unwrap_or(0);
        inserted += changed;
    }
    Ok(inserted)
}

pub async fn set_track_liked(
    state: &AppState,
    spotify_track_id: &str,
    liked: bool,
) -> Result<(), String> {
    if !is_connected(state) {
        return Err("Spotify is not connected.".to_string());
    }
    let uri = format!("spotify:track:{spotify_track_id}");
    let encoded = encode(&uri);
    let path = format!("/me/library?uris={encoded}");
    if liked {
        api_request(state, Method::PUT, &path, None).await?;
    } else {
        api_request(state, Method::DELETE, &path, None).await?;
    }
    Ok(())
}

fn plain_id(id: &str) -> &str {
    id.strip_prefix("spotify:").unwrap_or(id)
}

fn fill_track_from_album(track: &mut Track, album: &Album) {
    if track.album.is_empty() {
        track.album = album.title.clone();
    }
    track.album_id = Some(album.id.clone());
    if track.artist.is_empty() || track.artist == "Unknown Artist" {
        track.artist = album.artist.clone();
    }
    if track.artist_id.is_none() {
        track.artist_id = album.artist_id.clone();
    }
    if track.artwork_url.is_none() {
        track.artwork_url = album.artwork_url.clone();
    }
    if track.year.is_none() {
        track.year = album.year.clone();
    }
}

pub async fn album_detail(state: &AppState, id: &str) -> Result<CollectionDetail, String> {
    let album_id = plain_id(id);
    let value = api_get(state, &format!("/albums/{}?limit=50", encode(album_id))).await?;
    let album =
        parse_album(&value).ok_or_else(|| "Spotify returned an invalid album.".to_string())?;
    let mut tracks: Vec<Track> = array_items(&value, "/tracks/items")
        .iter()
        .filter_map(parse_track)
        .collect();
    if tracks.is_empty() {
        let tracks_value = api_get(
            state,
            &format!("/albums/{}/tracks?limit=50", encode(album_id)),
        )
        .await?;
        tracks = array_items(&tracks_value, "/items")
            .iter()
            .filter_map(parse_track)
            .collect();
    }
    for track in tracks.iter_mut() {
        fill_track_from_album(track, &album);
    }
    let subtitle = format!(
        "Album · {} · {} · {} {}",
        album.artist,
        album
            .year
            .clone()
            .unwrap_or_else(|| "Unknown year".to_string()),
        tracks.len().max(album.track_count as usize),
        if tracks.len() == 1 { "song" } else { "songs" }
    );
    Ok(CollectionDetail {
        id: album.id.clone(),
        kind: "album".to_string(),
        provider: "spotify".to_string(),
        title: album.title,
        subtitle: Some(subtitle),
        description: None,
        artwork_url: album.artwork_url,
        artwork_path: None,
        external_url: album.external_url,
        tracks,
        albums: Vec::new(),
        notice: None,
        editable: false,
    })
}

pub async fn artist_detail(state: &AppState, id: &str) -> Result<CollectionDetail, String> {
    let artist_id = plain_id(id);
    let artist_value = api_get(state, &format!("/artists/{}", encode(artist_id))).await?;
    let artist = parse_artist(&artist_value)
        .ok_or_else(|| "Spotify returned an invalid artist.".to_string())?;
    let albums_path = format!(
        "/artists/{}/albums?include_groups=album,single&limit=20",
        encode(artist_id)
    );
    let albums_future = api_get(state, &albums_path);
    let search_query = format!("artist:\"{}\"", artist.name.replace('"', " "));
    let tracks_path = format!("/search?q={}&type=track&limit=10", encode(&search_query));
    let tracks_future = api_get(state, &tracks_path);
    let (albums_res, tracks_res) = tokio::join!(albums_future, tracks_future);
    let mut notice_parts: Vec<String> = Vec::new();
    let mut albums: Vec<Album> = Vec::new();
    match albums_res {
        Ok(v) => {
            albums = array_items(&v, "/items")
                .iter()
                .filter_map(parse_album)
                .collect();
        }
        Err(e) => notice_parts.push(format!("Albums could not be loaded: {e}")),
    }
    let mut tracks: Vec<Track> = Vec::new();
    match tracks_res {
        Ok(v) => {
            tracks = array_items(&v, "/tracks/items")
                .iter()
                .filter_map(parse_track)
                .collect();
        }
        Err(e) => notice_parts.push(format!("Top songs could not be loaded: {e}")),
    }
    Ok(CollectionDetail {
        id: artist.id.clone(),
        kind: "artist".to_string(),
        provider: "spotify".to_string(),
        title: artist.name,
        subtitle: Some("Artist · Spotify".to_string()),
        description: None,
        artwork_url: artist.artwork_url,
        artwork_path: None,
        external_url: artist.external_url,
        tracks,
        albums,
        notice: if notice_parts.is_empty() {
            None
        } else {
            Some(notice_parts.join(" "))
        },
        editable: false,
    })
}

fn items_from_playlist_value(value: &Value) -> Vec<Track> {
    let mut out = Vec::new();
    let mut push = |entry: &Value| {
        let item = entry
            .get("item")
            .or_else(|| entry.get("track"))
            .unwrap_or(entry);
        if let Some(mut track) = parse_track(item) {
            track.added_at = None;
            out.push(track);
        }
    };
    for entry in array_items(value, "/items") {
        push(entry);
    }
    for entry in array_items(value, "/items/items") {
        push(entry);
    }
    out
}

pub async fn playlist_detail(state: &AppState, id: &str) -> Result<CollectionDetail, String> {
    let playlist_id = plain_id(id);
    let value = api_get(state, &format!("/playlists/{}", encode(playlist_id))).await?;
    let playlist = parse_playlist(&value)
        .ok_or_else(|| "Spotify returned an invalid playlist.".to_string())?;
    let mut tracks = items_from_playlist_value(&value);
    if tracks.is_empty() && playlist.track_count > 0 {
        let items_value = api_get(
            state,
            &format!("/playlists/{}/items?limit=50", encode(playlist_id)),
        )
        .await?;
        tracks = items_from_playlist_value(&items_value);
        if tracks.is_empty() {
            for entry in array_items(&items_value, "/items") {
                let item = entry
                    .get("item")
                    .or_else(|| entry.get("track"))
                    .unwrap_or(entry);
                if let Some(track) = parse_track(item) {
                    tracks.push(track);
                }
            }
        }
    }
    let notice = if tracks.is_empty() && playlist.track_count > 0 {
        Some("Spotify returned this playlist's details but not its songs. Development-mode apps only receive playlist items for playlists the account owns or collaborates on. Open the playlist in Spotify to see its songs.".to_string())
    } else {
        None
    };
    let owner = playlist
        .owner
        .clone()
        .unwrap_or_else(|| "Spotify".to_string());
    let count = tracks.len().max(playlist.track_count as usize);
    let subtitle = format!(
        "Playlist · {owner} · {count} {}",
        if count == 1 { "song" } else { "songs" }
    );
    Ok(CollectionDetail {
        id: playlist.id.clone(),
        kind: "playlist".to_string(),
        provider: "spotify".to_string(),
        title: playlist.name,
        subtitle: Some(subtitle),
        description: playlist.description,
        artwork_url: playlist.artwork_url,
        artwork_path: None,
        external_url: playlist.external_url,
        tracks,
        albums: Vec::new(),
        notice,
        editable: false,
    })
}

/// Small helper used by the settings screen to show the exact redirect URI.
pub fn redirect_uri() -> &'static str {
    REDIRECT_URI
}

pub fn oauth_scopes() -> &'static str {
    SCOPES
}

pub fn json_preview() -> Value {
    json!({ "redirectUri": REDIRECT_URI })
}
