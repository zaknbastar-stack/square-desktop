"""Apply the pending Rust compile fixes to the checked-out source."""

import pathlib
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent

FIXES = {
    "src-tauri/src/library.rs": [
        (
            "use std::collections::{HashMap, HashSet};",
            "use std::collections::HashMap;",
        ),
        (
            "use walkdir::WalkDir;\n\nuse crate::db;\nuse crate::lrc;",
            "use walkdir::WalkDir;\n\nuse crate::lrc;",
        ),
        (
            "    track.local_path = Some(path_string);\n",
            "    track.local_path = Some(path_string.clone());\n",
        ),
        (
            "                existing_artwork,\n                ref existing_folder,",
            "                ref existing_artwork,\n                ref existing_folder,",
        ),
    ],
    "src-tauri/src/lyrics.rs": [
        (
            '''    let mut serializer = form_urlencoded::Serializer::new(String::new());
    serializer.append_pair("track_name", track.title.trim());
    serializer.append_pair("artist_name", primary_artist(&track.artist));
    if !track.album.trim().is_empty() {
        serializer.append_pair("album_name", track.album.trim());
    }
    if track.duration_ms > 0 {
        serializer.append_pair("duration", &(track.duration_ms / 1000).to_string());
    }
    let url = format!("{LRCLIB_BASE}/api/get?{}", serializer.finish());''',
            '''    let url = {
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
    };''',
        ),
    ],
    "src-tauri/src/providers/spotify.rs": [
        (
            '''    let albums_future = api_get(
        state,
        &format!(
            "/artists/{}/albums?include_groups=album,single&limit=20",
            encode(artist_id)
        ),
    );
    let search_query = format!("artist:\\"{}\\"", artist.name.replace('"', " "));
    let tracks_future = api_get(
        state,
        &format!("/search?q={}&type=track&limit=10", encode(&search_query)),
    );''',
            '''    let albums_path = format!(
        "/artists/{}/albums?include_groups=album,single&limit=20",
        encode(artist_id)
    );
    let albums_future = api_get(state, &albums_path);
    let search_query = format!("artist:\\"{}\\"", artist.name.replace('"', " "));
    let tracks_path = format!("/search?q={}&type=track&limit=10", encode(&search_query));
    let tracks_future = api_get(state, &tracks_path);''',
        ),
    ],
}


def main() -> int:
    for rel, pairs in FIXES.items():
        path = ROOT / rel
        raw = path.read_bytes().decode("utf-8")
        crlf = "\r\n" in raw
        text = raw.replace("\r\n", "\n")
        for old, new in pairs:
            count = text.count(old)
            if count != 1:
                first = old.splitlines()[0]
                print(f"{rel}: expected 1 match, found {count}: {first!r}")
                return 1
            text = text.replace(old, new)
        if crlf:
            text = text.replace("\n", "\r\n")
        path.write_bytes(text.encode("utf-8"))
        print(f"patched {rel}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
