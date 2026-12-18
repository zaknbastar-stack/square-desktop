//! Parsing and formatting for LRC, enhanced LRC and TTML lyrics.
//!
//! This module has no network or database access so it can be unit tested on
//! its own. All timestamps are milliseconds.

use quick_xml::events::Event;
use quick_xml::Reader;

use crate::models::{now_ms, LyricLine, LyricWord, LyricsDoc};

/// Parses an LRC timestamp such as `01:02.34`, `01:02.345` or `1:02:34`.
pub fn parse_lrc_timestamp(tag: &str) -> Option<i64> {
    let trimmed = tag.trim();
    let normalized = trimmed.replace(',', ".");
    let parts: Vec<&str> = normalized.split(':').collect();
    if parts.len() < 2 || parts.len() > 3 {
        return None;
    }
    let mut nums: Vec<f64> = Vec::with_capacity(parts.len());
    for part in &parts {
        if part.is_empty() {
            return None;
        }
        let value: f64 = part.parse().ok()?;
        if !value.is_finite() || value < 0.0 {
            return None;
        }
        nums.push(value);
    }
    let total_seconds = if nums.len() == 2 {
        nums[0] * 60.0 + nums[1]
    } else if !parts[2].contains('.') && parts[2].len() <= 2 {
        // Legacy LRC form [mm:ss:xx] where the last field is centiseconds.
        nums[0] * 60.0 + nums[1] + nums[2] / 100.0
    } else {
        nums[0] * 3600.0 + nums[1] * 60.0 + nums[2]
    };
    if total_seconds < 0.0 {
        return None;
    }
    Some((total_seconds * 1000.0).round() as i64)
}

/// Parses a TTML clock value: `6.047`, `1:06.100`, `00:01:06.100`.
pub fn parse_clock_ms(raw: &str) -> Option<i64> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return None;
    }
    let normalized = trimmed.replace(',', ".");
    // Strip an optional trailing "s" used by some TTML producers.
    let normalized = normalized.trim_end_matches('s');
    let parts: Vec<&str> = normalized.split(':').collect();
    if parts.len() > 3 {
        return None;
    }
    let mut total = 0.0_f64;
    for part in parts {
        if part.is_empty() {
            return None;
        }
        let value: f64 = part.parse().ok()?;
        if !value.is_finite() || value < 0.0 {
            return None;
        }
        total = total * 60.0 + value;
    }
    Some((total * 1000.0).round() as i64)
}

/// Formats milliseconds as `mm:ss.xx` (centiseconds).
pub fn format_lrc_time(ms: i64) -> String {
    let clamped = ms.max(0);
    let minutes = clamped / 60_000;
    let seconds = (clamped % 60_000) / 1000;
    let centis = (clamped % 1000) / 10;
    format!("{minutes:02}:{seconds:02}.{centis:02}")
}

fn collapse_ws(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    let mut last_space = false;
    for ch in text.trim().chars() {
        if ch.is_whitespace() {
            if !last_space {
                out.push(' ');
            }
            last_space = true;
        } else {
            out.push(ch);
            last_space = false;
        }
    }
    out
}

fn parse_words(text: &str, anchor_ms: i64, fallback_end: i64) -> (String, Vec<LyricWord>) {
    if !text.contains('<') {
        return (text.to_string(), Vec::new());
    }
    let mut plain = String::new();
    let mut words: Vec<LyricWord> = Vec::new();
    let mut leading = String::new();
    let mut current: Option<(i64, String)> = None;
    let mut pos = 0usize;
    let bytes = text.as_bytes();
    while pos < bytes.len() {
        if bytes[pos] == b'<' {
            if let Some(rel_close) = text[pos + 1..].find('>') {
                let close = pos + 1 + rel_close;
                let tag = &text[pos + 1..close];
                if let Some(tag_ms) = parse_lrc_timestamp(tag) {
                    if let Some((start_ms, buf)) = current.take() {
                        if !buf.is_empty() {
                            words.push(LyricWord {
                                start_ms,
                                end_ms: tag_ms.max(start_ms),
                                text: buf,
                            });
                        }
                    } else if words.is_empty() && !leading.is_empty() {
                        // Text before the first word timestamp belongs to the line start.
                        words.push(LyricWord {
                            start_ms: anchor_ms,
                            end_ms: tag_ms.max(anchor_ms),
                            text: std::mem::take(&mut leading),
                        });
                    }
                    current = Some((tag_ms, String::new()));
                    pos = close + 1;
                    continue;
                }
            }
        }
        let next = text[pos..]
            .find('<')
            .map(|r| pos + r)
            .unwrap_or(bytes.len());
        let end = if next == pos { pos + 1 } else { next };
        let chunk = &text[pos..end];
        plain.push_str(chunk);
        if let Some((_, buf)) = current.as_mut() {
            buf.push_str(chunk);
        } else if words.is_empty() {
            leading.push_str(chunk);
        }
        pos = end;
    }
    if let Some((start_ms, buf)) = current.take() {
        if !buf.is_empty() {
            words.push(LyricWord {
                start_ms,
                end_ms: fallback_end.max(start_ms + 250),
                text: buf,
            });
        }
    }
    // Normalize word ends so they are monotonic and at least 100 ms long.
    for i in 0..words.len() {
        let next_start = words.get(i + 1).map(|w| w.start_ms);
        if let Some(ns) = next_start {
            if words[i].end_ms <= words[i].start_ms || words[i].end_ms > ns {
                words[i].end_ms = ns;
            }
        }
        if words[i].end_ms <= words[i].start_ms {
            words[i].end_ms = words[i].start_ms + 250;
        }
    }
    (plain.trim().to_string(), words)
}

fn plain_doc(raw: &str, source: &str, source_label: &str, origin: &str) -> LyricsDoc {
    let mut lines: Vec<LyricLine> = Vec::new();
    let mut previous_blank = false;
    for raw_line in raw.replace("\r\n", "\n").replace('\r', "\n").split('\n') {
        let trimmed = raw_line.trim();
        if trimmed.starts_with('[') && trimmed.ends_with(']') && trimmed.len() > 2 {
            // Metadata-only LRC headers such as [ar:...] or [offset:...] are not lyric text.
            let inner = &trimmed[1..trimmed.len() - 1];
            if let Some((key, _value)) = inner.split_once(':') {
                let key = key.trim().to_ascii_lowercase();
                if matches!(
                    key.as_str(),
                    "ar" | "ti"
                        | "al"
                        | "au"
                        | "by"
                        | "offset"
                        | "length"
                        | "re"
                        | "ve"
                        | "tool"
                        | "la"
                        | "lr"
                ) {
                    continue;
                }
            }
            if inner.chars().all(|c| c.is_ascii_digit()) {
                continue;
            }
        }
        if trimmed.is_empty() {
            if !previous_blank && !lines.is_empty() {
                lines.push(LyricLine {
                    start_ms: None,
                    end_ms: None,
                    text: String::new(),
                    words: Vec::new(),
                    translation: None,
                    is_background: false,
                });
                previous_blank = true;
            }
            continue;
        }
        previous_blank = false;
        lines.push(LyricLine {
            start_ms: None,
            end_ms: None,
            text: trimmed.to_string(),
            words: Vec::new(),
            translation: None,
            is_background: false,
        });
    }
    while lines.last().map(|l| l.text.is_empty()).unwrap_or(false) {
        lines.pop();
    }
    while lines.first().map(|l| l.text.is_empty()).unwrap_or(false) {
        lines.remove(0);
    }
    LyricsDoc::new(lines, false, source, source_label, origin)
}

/// Parses LRC, enhanced LRC or plain text. Never fails: text with no timestamps
/// becomes an unsynchronized document.
pub fn parse_lrc(raw: &str, source: &str, source_label: &str, origin: &str) -> LyricsDoc {
    let cleaned = raw
        .trim_start_matches('\u{feff}')
        .replace("\r\n", "\n")
        .replace('\r', "\n");
    let mut offset_ms: i64 = 0;
    // (group anchor timestamp, raw timestamp, timestamp with offset, text)
    let mut raw_lines: Vec<(i64, i64, i64, String)> = Vec::new();

    for line in cleaned.split('\n') {
        let mut rest = line.trim_start();
        let mut times: Vec<i64> = Vec::new();
        loop {
            if !rest.starts_with('[') {
                break;
            }
            let Some(close) = rest.find(']') else { break };
            let tag = &rest[1..close];
            if let Some(ms) = parse_lrc_timestamp(tag) {
                times.push(ms);
                rest = &rest[close + 1..];
                continue;
            }
            let lower = tag.trim().to_ascii_lowercase();
            if let Some(value) = lower.strip_prefix("offset:") {
                if let Ok(v) = value.trim().parse::<i64>() {
                    offset_ms = v;
                }
                rest = &rest[close + 1..];
                continue;
            }
            break;
        }
        if times.is_empty() {
            continue;
        }
        let text = rest.trim().to_string();
        let anchor = times[0];
        for t in &times {
            raw_lines.push((anchor, *t, t + offset_ms, text.clone()));
        }
    }

    if raw_lines.is_empty() {
        return plain_doc(&cleaned, source, source_label, origin);
    }

    raw_lines.sort_by_key(|l| l.1);
    // Collapse exact duplicates (same start and text).
    raw_lines.dedup_by(|a, b| a.2 == b.2 && a.3 == b.3);

    let mut lines: Vec<LyricLine> = Vec::with_capacity(raw_lines.len());
    for i in 0..raw_lines.len() {
        let (anchor, _raw_start, start_ms, ref text) = raw_lines[i];
        let next_start = raw_lines.get(i + 1).map(|l| l.2);
        let hint_end = match next_start {
            Some(n) if n > start_ms && n - start_ms <= 15_000 => n,
            _ => start_ms + 5_000,
        };
        let (plain_text, mut words) = parse_words(text, anchor, hint_end);
        // Repeated timestamps share word tags written relative to the anchor.
        let shift = start_ms - anchor;
        if shift != 0 {
            for w in words.iter_mut() {
                w.start_ms += shift;
                w.end_ms += shift;
            }
        }
        let line_text = if plain_text.is_empty() && !words.is_empty() {
            words
                .iter()
                .map(|w| w.text.as_str())
                .collect::<String>()
                .trim()
                .to_string()
        } else {
            plain_text
        };
        if line_text.is_empty() && words.is_empty() {
            // Timed blank line: an instrumental gap. Keep it so the highlight clears.
            lines.push(LyricLine {
                start_ms: Some(start_ms.max(0)),
                end_ms: next_start.filter(|n| *n > start_ms && *n - start_ms <= 15_000),
                text: String::new(),
                words: Vec::new(),
                translation: None,
                is_background: false,
            });
            continue;
        }
        let line_end = next_start
            .filter(|n| *n > start_ms && *n - start_ms <= 15_000)
            .or_else(|| words.iter().map(|w| w.end_ms).max())
            .unwrap_or(start_ms + 5_000);
        lines.push(LyricLine {
            start_ms: Some(start_ms.max(0)),
            end_ms: Some(line_end.max(start_ms)),
            text: line_text,
            words,
            translation: None,
            is_background: false,
        });
    }

    // Trim leading and trailing timed blanks and collapse runs of blanks.
    while lines.last().map(|l| l.text.is_empty()).unwrap_or(false) {
        lines.pop();
    }
    while lines.first().map(|l| l.text.is_empty()).unwrap_or(false) {
        lines.remove(0);
    }
    let mut compact: Vec<LyricLine> = Vec::with_capacity(lines.len());
    for line in lines {
        if line.text.is_empty() && compact.last().map(|l| l.text.is_empty()).unwrap_or(false) {
            continue;
        }
        compact.push(line);
    }

    if compact.iter().all(|l| l.start_ms.is_none()) {
        return plain_doc(&cleaned, source, source_label, origin);
    }

    let mut doc = LyricsDoc::new(compact, true, source, source_label, origin);
    doc.updated_at = now_ms();
    // Apply the LRC offset to word timelines too; timestamps already include it.
    doc
}

/// Adds text to the current timed span. Whitespace between spans attaches to
/// the previous word so normal word spacing is preserved; non-whitespace
/// outside any span becomes untimed line text.
fn push_ttml_text(
    text: &str,
    current_word: &mut Option<LyricWord>,
    p_words: &mut [LyricWord],
    p_extra: &mut String,
) {
    if let Some(w) = current_word.as_mut() {
        w.text.push_str(text);
    } else if text.chars().all(|c| c.is_whitespace()) {
        if let Some(last) = p_words.last_mut() {
            last.text.push_str(text);
        } else {
            p_extra.push_str(text);
        }
    } else {
        p_extra.push_str(text);
    }
}

/// Parses Apple Music style TTML as returned by lrc.red and AMLL.
/// Handles `<p begin end>` lines with nested timed `<span>` words and ignores
/// background and translation spans.
pub fn parse_ttml(raw: &str, source: &str, source_label: &str, origin: &str) -> Option<LyricsDoc> {
    let lower = raw.to_ascii_lowercase();
    if !lower.contains("<p") && !lower.contains(":p") {
        return None;
    }
    let mut reader = Reader::from_str(raw);
    let mut lines: Vec<LyricLine> = Vec::new();

    let mut in_paragraph = false;
    let mut p_begin: Option<i64> = None;
    let mut p_end: Option<i64> = None;
    let mut p_words: Vec<LyricWord> = Vec::new();
    let mut p_extra = String::new();
    let mut current_word: Option<LyricWord> = None;
    let mut skip_depth: usize = 0;

    loop {
        match reader.read_event() {
            Ok(Event::Start(e)) => {
                let name = String::from_utf8_lossy(e.local_name().as_ref()).to_ascii_lowercase();
                if in_paragraph {
                    if skip_depth > 0 {
                        if name == "span" {
                            skip_depth += 1;
                        }
                        continue;
                    }
                    if name == "span" {
                        let mut role = String::new();
                        let mut begin: Option<i64> = None;
                        let mut end: Option<i64> = None;
                        for attr in e.attributes().flatten() {
                            let key =
                                String::from_utf8_lossy(attr.key.as_ref()).to_ascii_lowercase();
                            let value = attr
                                .unescape_value()
                                .map(|v| v.into_owned())
                                .unwrap_or_default();
                            if key.ends_with("role") {
                                role = value.trim().to_ascii_lowercase();
                            } else if key == "begin" {
                                begin = parse_clock_ms(&value);
                            } else if key == "end" {
                                end = parse_clock_ms(&value);
                            }
                        }
                        if matches!(role.as_str(), "x-bg" | "x-translation" | "x-roman") {
                            skip_depth = 1;
                        } else if let Some(begin_ms) = begin {
                            if let Some(mut w) = current_word.take() {
                                if w.end_ms <= w.start_ms {
                                    w.end_ms = begin_ms.max(w.start_ms + 100);
                                }
                                if !w.text.is_empty() {
                                    p_words.push(w);
                                }
                            }
                            current_word = Some(LyricWord {
                                start_ms: begin_ms,
                                end_ms: end.unwrap_or(begin_ms + 400).max(begin_ms + 100),
                                text: String::new(),
                            });
                        }
                    }
                } else if name == "p" {
                    in_paragraph = true;
                    p_begin = None;
                    p_end = None;
                    p_words.clear();
                    p_extra.clear();
                    current_word = None;
                    skip_depth = 0;
                    for attr in e.attributes().flatten() {
                        let key = String::from_utf8_lossy(attr.key.as_ref()).to_ascii_lowercase();
                        let value = attr
                            .unescape_value()
                            .map(|v| v.into_owned())
                            .unwrap_or_default();
                        if key == "begin" {
                            p_begin = parse_clock_ms(&value);
                        } else if key == "end" {
                            p_end = parse_clock_ms(&value);
                        }
                    }
                }
            }
            Ok(Event::Empty(e)) => {
                if in_paragraph && skip_depth == 0 {
                    let name =
                        String::from_utf8_lossy(e.local_name().as_ref()).to_ascii_lowercase();
                    if name == "br" {
                        if let Some(w) = current_word.as_mut() {
                            w.text.push(' ');
                        } else {
                            p_extra.push(' ');
                        }
                    }
                    if name == "span" {
                        // A self-closing timed span is treated as a one-word span.
                        let mut begin: Option<i64> = None;
                        let mut end: Option<i64> = None;
                        let mut role = String::new();
                        let mut text = String::new();
                        for attr in e.attributes().flatten() {
                            let key =
                                String::from_utf8_lossy(attr.key.as_ref()).to_ascii_lowercase();
                            let value = attr
                                .unescape_value()
                                .map(|v| v.into_owned())
                                .unwrap_or_default();
                            if key == "begin" {
                                begin = parse_clock_ms(&value);
                            } else if key == "end" {
                                end = parse_clock_ms(&value);
                            } else if key.ends_with("role") {
                                role = value;
                            } else if key == "text" {
                                text = value;
                            }
                        }
                        if !matches!(
                            role.to_ascii_lowercase().as_str(),
                            "x-bg" | "x-translation" | "x-roman"
                        ) {
                            if let (Some(begin_ms), Some(end_ms)) = (begin, end) {
                                if !text.is_empty() {
                                    p_words.push(LyricWord {
                                        start_ms: begin_ms,
                                        end_ms: end_ms.max(begin_ms + 50),
                                        text,
                                    });
                                }
                            }
                        }
                    }
                }
            }
            Ok(Event::Text(t)) => {
                if in_paragraph && skip_depth == 0 {
                    let text = t.xml_content().map(|v| v.into_owned()).unwrap_or_default();
                    if !text.is_empty() {
                        push_ttml_text(&text, &mut current_word, &mut p_words, &mut p_extra);
                    }
                }
            }
            Ok(Event::CData(c)) => {
                if in_paragraph && skip_depth == 0 {
                    let text = String::from_utf8_lossy(c.as_ref()).into_owned();
                    push_ttml_text(&text, &mut current_word, &mut p_words, &mut p_extra);
                }
            }
            Ok(Event::GeneralRef(r)) => {
                if in_paragraph && skip_depth == 0 {
                    let resolved = match r.resolve_char_ref() {
                        Ok(Some(ch)) => Some(ch.to_string()),
                        _ => match r.decode().ok().as_deref() {
                            Some("amp") => Some("&".to_string()),
                            Some("lt") => Some("<".to_string()),
                            Some("gt") => Some(">".to_string()),
                            Some("quot") => Some("\"".to_string()),
                            Some("apos") => Some("'".to_string()),
                            Some("nbsp") => Some(" ".to_string()),
                            _ => None,
                        },
                    };
                    if let Some(text) = resolved {
                        push_ttml_text(&text, &mut current_word, &mut p_words, &mut p_extra);
                    }
                }
            }
            Ok(Event::End(e)) => {
                let name = String::from_utf8_lossy(e.local_name().as_ref()).to_ascii_lowercase();
                if !in_paragraph {
                    continue;
                }
                if skip_depth > 0 {
                    if name == "span" {
                        skip_depth = skip_depth.saturating_sub(1);
                    }
                    continue;
                }
                if name == "span" {
                    if let Some(mut w) = current_word.take() {
                        if w.end_ms <= w.start_ms {
                            w.end_ms = w.start_ms + 300;
                        }
                        if !w.text.is_empty() {
                            p_words.push(w);
                        }
                    }
                } else if name == "p" {
                    if let Some(mut w) = current_word.take() {
                        if w.end_ms <= w.start_ms {
                            w.end_ms = w.start_ms + 300;
                        }
                        if !w.text.is_empty() {
                            p_words.push(w);
                        }
                    }
                    let start = p_begin
                        .or_else(|| p_words.first().map(|w| w.start_ms))
                        .filter(|v| *v >= 0);
                    let word_text: String = p_words.iter().map(|w| w.text.as_str()).collect();
                    let joined = collapse_ws(&if p_words.is_empty() {
                        p_extra.clone()
                    } else {
                        word_text
                    });
                    if let Some(start_ms) = start {
                        if !joined.is_empty() {
                            // Assign missing word ends from the next word or the line end.
                            for i in 0..p_words.len() {
                                if p_words[i].end_ms <= p_words[i].start_ms {
                                    let next = p_words.get(i + 1).map(|w| w.start_ms);
                                    p_words[i].end_ms = next
                                        .unwrap_or(p_end.unwrap_or(start_ms + 3000))
                                        .max(p_words[i].start_ms + 50);
                                }
                            }
                            let words = if p_words.len() > 1 {
                                p_words.clone()
                            } else {
                                Vec::new()
                            };
                            let last_word_end = p_words
                                .iter()
                                .map(|w| w.end_ms)
                                .max()
                                .unwrap_or(start_ms + 3000);
                            let end_ms = p_end.unwrap_or(last_word_end).max(start_ms + 100);
                            lines.push(LyricLine {
                                start_ms: Some(start_ms),
                                end_ms: Some(end_ms),
                                text: joined,
                                words,
                                translation: None,
                                is_background: false,
                            });
                        }
                    }
                    in_paragraph = false;
                    p_begin = None;
                    p_end = None;
                    p_words.clear();
                    p_extra.clear();
                    current_word = None;
                    skip_depth = 0;
                }
            }
            Ok(Event::Eof) => break,
            Err(_) => break,
            _ => {}
        }
    }

    if lines.is_empty() {
        return None;
    }
    lines.sort_by_key(|l| l.start_ms.unwrap_or(0));
    let mut doc = LyricsDoc::new(lines, true, source, source_label, origin);
    doc.updated_at = now_ms();
    Some(doc)
}

/// Validates and normalizes a document that came from the frontend (manual
/// edits, timestamp editor or LRC import).
pub fn sanitize_doc(mut doc: LyricsDoc) -> LyricsDoc {
    for line in doc.lines.iter_mut() {
        line.text = line.text.trim().to_string();
        line.translation = line
            .translation
            .take()
            .map(|t| t.trim().to_string())
            .filter(|t| !t.is_empty());
        if let Some(start) = line.start_ms {
            line.start_ms = Some(start.max(0));
        }
        if let Some(end) = line.end_ms {
            line.end_ms = Some(end.max(0));
        }
        let mut clean_words: Vec<LyricWord> = Vec::new();
        for word in line.words.drain(..) {
            let start = word.start_ms.max(0);
            let end = word.end_ms.max(start + 50);
            if !word.text.is_empty() {
                clean_words.push(LyricWord {
                    start_ms: start,
                    end_ms: end,
                    text: word.text,
                });
            }
        }
        line.words = clean_words;
    }
    doc.lines
        .retain(|l| !l.text.is_empty() || !l.words.is_empty() || l.start_ms.is_some());
    let has_timed = doc.lines.iter().any(|l| l.start_ms.is_some());
    if has_timed {
        // Keep only timed lines; untimed lines cannot be placed on the timeline.
        doc.lines.retain(|l| l.start_ms.is_some());
        doc.lines.sort_by_key(|l| l.start_ms.unwrap_or(0));
        for i in 0..doc.lines.len() {
            let start = doc.lines[i].start_ms.unwrap_or(0);
            let next_start = doc.lines.get(i + 1).and_then(|l| l.start_ms);
            let current_end = doc.lines[i].end_ms;
            let end = match current_end {
                Some(e) if e > start => e,
                _ => match next_start {
                    Some(n) if n > start && n - start <= 30_000 => n,
                    _ => doc.lines[i]
                        .words
                        .iter()
                        .map(|w| w.end_ms)
                        .max()
                        .unwrap_or(start + 4_000),
                },
            };
            doc.lines[i].end_ms = Some(end.max(start + 100));
        }
        doc.synced = true;
        doc.word_synced = doc.lines.iter().any(|l| !l.words.is_empty());
    } else {
        doc.lines.retain(|l| !l.text.is_empty());
        doc.synced = false;
        doc.word_synced = false;
    }
    doc.updated_at = now_ms();
    doc
}

/// Produces standard or enhanced LRC text for export.
pub fn format_lrc(doc: &LyricsDoc) -> String {
    let mut out = String::new();
    for line in &doc.lines {
        let Some(start) = line.start_ms else {
            if !line.text.is_empty() {
                out.push_str(&line.text);
                out.push('\n');
            }
            continue;
        };
        out.push('[');
        out.push_str(&format_lrc_time(start));
        out.push(']');
        if doc.word_synced && line.words.len() > 1 {
            for word in &line.words {
                out.push('<');
                out.push_str(&format_lrc_time(word.start_ms));
                out.push('>');
                out.push_str(&word.text);
            }
            out.push('\n');
        } else {
            out.push(' ');
            out.push_str(&line.text);
            out.push('\n');
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_timestamps() {
        assert_eq!(parse_lrc_timestamp("01:02.50"), Some(62_500));
        assert_eq!(parse_lrc_timestamp("1:02.345"), Some(62_345));
        assert_eq!(parse_lrc_timestamp("1:02:34"), Some(62_340));
        assert_eq!(parse_lrc_timestamp("ar:Artist"), None);
        assert_eq!(parse_clock_ms("6.047"), Some(6_047));
        assert_eq!(parse_clock_ms("1:06.100"), Some(66_100));
        assert_eq!(format_lrc_time(62_500), "01:02.50");
    }

    #[test]
    fn parses_lrc_with_multiple_timestamps_and_word_tags() {
        let raw = "[ar:Adele]\n[offset:500]\n[00:10.00][00:20.00]Hello <00:10.50>world\n[00:12.00]Second line\n[00:30.00]Third line\n";
        let doc = parse_lrc(raw, "Test", "Test", "imported");
        assert!(doc.synced);
        assert!(doc.word_synced);
        // offset adds half a second, repeated chorus timestamp makes four timed lines.
        let starts: Vec<i64> = doc.lines.iter().filter_map(|l| l.start_ms).collect();
        assert_eq!(starts, vec![10_500, 12_500, 20_500, 30_500]);
        let first = &doc.lines[0];
        assert_eq!(first.text, "Hello world");
        assert_eq!(first.words.len(), 2);
        assert_eq!(first.words[0].start_ms, 10_500);
        assert_eq!(first.words[1].start_ms, 11_000);
        let repeat = &doc.lines[2];
        assert_eq!(repeat.text, "Hello world");
        assert_eq!(repeat.words[0].start_ms, 20_500);
    }

    #[test]
    fn plain_text_falls_back_to_unsynced() {
        let doc = parse_lrc(
            "Line one\nLine two\n\n\nLine three\n",
            "Manual",
            "Manual",
            "imported",
        );
        assert!(!doc.synced);
        assert_eq!(doc.lines.len(), 4);
        assert!(doc.lines.iter().all(|l| l.start_ms.is_none()));
        assert_eq!(doc.lines[0].text, "Line one");
    }

    #[test]
    fn formats_roundtrip_lrc() {
        let raw = "[00:01.00]One\n[00:03.50]Two\n";
        let doc = parse_lrc(raw, "Test", "Test", "imported");
        let formatted = format_lrc(&doc);
        let again = parse_lrc(&formatted, "Test", "Test", "imported");
        assert_eq!(again.lines.len(), 2);
        assert_eq!(again.lines[1].start_ms, Some(3_500));
        assert_eq!(again.lines[1].text, "Two");
    }

    #[test]
    fn parses_ttml_words_and_preserves_spacing() {
        let ttml = r#"<tt xmlns="http://www.w3.org/ns/ttml"><body><div><p begin="6.047" end="10.344"><span begin="6.047" end="7.279">Hello,</span> <span begin="8.899" end="9.244">it's</span> <span begin="9.244" end="10.344">me</span></p><p begin="11.706" end="12.5"><span begin="11.706" end="11.9">every</span><span begin="11.9" end="12.5">thing</span></p></div></body></tt>"#;
        let doc = parse_ttml(ttml, "lrc.red", "lrc.red", "provider").expect("ttml");
        assert!(doc.synced && doc.word_synced);
        assert_eq!(doc.lines.len(), 2);
        assert_eq!(doc.lines[0].text, "Hello, it's me");
        assert_eq!(doc.lines[0].words.len(), 3);
        assert_eq!(doc.lines[1].text, "everything");
    }

    #[test]
    fn sanitize_sorts_and_drops_bad_lines() {
        let doc = LyricsDoc {
            lines: vec![
                LyricLine {
                    start_ms: Some(5000),
                    end_ms: None,
                    text: "Later".into(),
                    words: vec![],
                    translation: None,
                    is_background: false,
                },
                LyricLine {
                    start_ms: Some(1000),
                    end_ms: None,
                    text: "Earlier".into(),
                    words: vec![],
                    translation: None,
                    is_background: false,
                },
                LyricLine {
                    start_ms: None,
                    end_ms: None,
                    text: "Floating".into(),
                    words: vec![],
                    translation: None,
                    is_background: false,
                },
            ],
            synced: false,
            word_synced: false,
            instrumental: false,
            source: "Manual".into(),
            source_label: "Manual".into(),
            source_url: None,
            origin: "edited".into(),
            updated_at: 0,
        };
        let clean = sanitize_doc(doc);
        assert!(clean.synced);
        assert_eq!(clean.lines.len(), 2);
        assert_eq!(clean.lines[0].text, "Earlier");
        assert_eq!(clean.lines[0].end_ms, Some(5000));
    }
}
