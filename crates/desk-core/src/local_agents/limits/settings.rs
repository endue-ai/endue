//! The status command in Claude Code's settings file (`statusLine.command`), changed in place: the
//! reporter's command goes where the person's was, and every other byte of the file stays as the
//! person wrote it. What was there is kept (`Original`), so removing the reporter is the exact
//! inverse. The text is checked as JSON first; the scanner below only finds byte ranges in it.

use std::ops::Range;

use serde::{Deserialize, Serialize};

/// What the install replaced, so remove can put it back byte for byte.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "lowercase")]
pub(crate) enum Original {
    /// The file was not there; the install made it whole.
    Missing { inserted: String },
    /// The person's status command, as its JSON string was written.
    Command { literal: String },
    /// `statusLine` held something else; this was its value.
    Value { literal: String },
    /// The install added this text, a member, where there was none.
    Member { inserted: String },
}

fn ws(b: &[u8], mut i: usize) -> usize {
    while i < b.len() && matches!(b[i], b' ' | b'\t' | b'\n' | b'\r') {
        i += 1;
    }
    i
}

/// Just past the string starting at `i`.
fn string_end(b: &[u8], i: usize) -> Option<usize> {
    let mut j = i + 1;
    while j < b.len() {
        match b[j] {
            b'\\' => j += 2,
            b'"' => return Some(j + 1),
            _ => j += 1,
        }
    }
    None
}

/// Just past the value starting at `i`.
fn value_end(b: &[u8], i: usize) -> Option<usize> {
    match b.get(i)? {
        b'"' => string_end(b, i),
        b'{' | b'[' => {
            let mut depth = 0usize;
            let mut j = i;
            while j < b.len() {
                match b[j] {
                    b'"' => {
                        j = string_end(b, j)?;
                        continue;
                    }
                    b'{' | b'[' => depth += 1,
                    b'}' | b']' => {
                        depth -= 1;
                        if depth == 0 {
                            return Some(j + 1);
                        }
                    }
                    _ => {}
                }
                j += 1;
            }
            None
        }
        _ => {
            let end = b[i..]
                .iter()
                .position(|c| matches!(c, b',' | b'}' | b']' | b' ' | b'\t' | b'\n' | b'\r'))
                .map_or(b.len(), |n| i + n);
            Some(end)
        }
    }
}

/// One member of an object: its decoded key and its value's range.
struct Member {
    key: String,
    value: Range<usize>,
}

/// The members of the object whose `{` is at `open`.
fn members(text: &str, open: usize) -> Option<Vec<Member>> {
    let b = text.as_bytes();
    let mut out = Vec::new();
    let mut i = ws(b, open + 1);
    if b.get(i) == Some(&b'}') {
        return Some(out);
    }
    loop {
        let key_end = string_end(b, i)?;
        let key: String = serde_json::from_str(&text[i..key_end]).ok()?;
        i = ws(b, key_end);
        if b.get(i) != Some(&b':') {
            return None;
        }
        let start = ws(b, i + 1);
        let end = value_end(b, start)?;
        out.push(Member {
            key,
            value: start..end,
        });
        i = ws(b, end);
        match b.get(i)? {
            b',' => i = ws(b, i + 1),
            b'}' => return Some(out),
            _ => return None,
        }
    }
}

/// Where the status line is: the root's `{`, `statusLine`'s value and its `command`'s.
struct Found {
    root: usize,
    status: Option<Range<usize>>,
    command: Option<Range<usize>>,
}

fn find(text: &str) -> Option<Found> {
    serde_json::from_str::<serde_json::Value>(text)
        .ok()?
        .as_object()?;
    let b = text.as_bytes();
    let root = ws(b, if text.starts_with('\u{feff}') { 3 } else { 0 });
    let status = members(text, root)?
        .into_iter()
        .find(|m| m.key == "statusLine")
        .map(|m| m.value);
    let command = status
        .clone()
        .filter(|s| b[s.start] == b'{')
        .and_then(|s| members(text, s.start))
        .and_then(|ms| ms.into_iter().find(|m| m.key == "command"))
        .map(|m| m.value)
        .filter(|v| b[v.start] == b'"');
    Some(Found {
        root,
        status,
        command,
    })
}

/// Whether `text` is a JSON object the status line can be found in.
pub(crate) fn readable(text: &str) -> bool {
    text.trim().is_empty() || find(text).is_some()
}

/// The status command the file holds, decoded.
pub(crate) fn command(text: &str) -> Option<String> {
    let found = find(text)?;
    serde_json::from_str(&text[found.command?]).ok()
}

fn json(text: &str) -> String {
    serde_json::Value::String(text.to_owned()).to_string()
}

fn status_member(command: &str) -> String {
    format!(
        "\"statusLine\": {{ \"type\": \"command\", \"command\": {} }}",
        json(command)
    )
}

/// `text` with `wrap(the person's command)` as its status command, and what it replaced.
pub(crate) fn install(
    text: &str,
    wrap: impl Fn(Option<&str>) -> String,
) -> Option<(String, Original)> {
    if text.trim().is_empty() {
        let inserted = format!("\n  {}", status_member(&wrap(None)));
        let whole = format!("{{{inserted}\n}}\n");
        return Some((whole, Original::Missing { inserted }));
    }
    let found = find(text)?;
    let splice =
        |at: Range<usize>, with: &str| format!("{}{with}{}", &text[..at.start], &text[at.end..]);
    if let Some(at) = found.command {
        let literal = text[at.clone()].to_owned();
        let old: String = serde_json::from_str(&literal).ok()?;
        let old = Some(old.as_str()).filter(|c| !c.trim().is_empty());
        return Some((splice(at, &json(&wrap(old))), Original::Command { literal }));
    }
    let b = text.as_bytes();
    if let Some(status) = found.status {
        if b[status.start] == b'{' {
            // A status line without a command: the command goes in first.
            let inner = ws(b, status.start + 1);
            let comma = if b[inner] == b'}' { " " } else { ", " };
            let inserted = format!(" \"command\": {}{comma}", json(&wrap(None)));
            let at = status.start + 1;
            return Some((splice(at..at, &inserted), Original::Member { inserted }));
        }
        let literal = text[status.clone()].to_owned();
        let with = format!(
            "{{ \"type\": \"command\", \"command\": {} }}",
            json(&wrap(None))
        );
        return Some((splice(status, &with), Original::Value { literal }));
    }
    let first = ws(b, found.root + 1);
    let gap = &text[found.root + 1..first];
    let gap = if gap.is_empty() { " " } else { gap };
    let member = status_member(&wrap(None));
    let inserted = if b[first] == b'}' {
        format!("{gap}{member}")
    } else {
        format!("{gap}{member},")
    };
    let at = found.root + 1;
    Some((splice(at..at, &inserted), Original::Member { inserted }))
}

/// `text` with the reporter taken out as `original` says, when its status command is still
/// `ours`; None when it is not there to take out. `Missing` leaves the member out of the file the
/// install made.
pub(crate) fn remove(
    text: &str,
    original: &Original,
    ours: impl Fn(&str) -> bool,
) -> Option<String> {
    let found = find(text)?;
    let current: String = serde_json::from_str(&text[found.command.clone()?]).ok()?;
    if !ours(&current) {
        return None;
    }
    let splice =
        |at: Range<usize>, with: &str| format!("{}{with}{}", &text[..at.start], &text[at.end..]);
    match original {
        Original::Command { literal } => Some(splice(found.command?, literal)),
        Original::Value { literal } => Some(splice(found.status?, literal)),
        Original::Member { inserted } | Original::Missing { inserted } => {
            (text.matches(inserted.as_str()).count() == 1)
                .then(|| text.replacen(inserted.as_str(), "", 1))
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn wrap(old: Option<&str>) -> String {
        format!(
            "sh r.sh{}",
            old.map(|o| format!(" '{o}'")).unwrap_or_default()
        )
    }

    fn ours(c: &str) -> bool {
        c.starts_with("sh r.sh")
    }

    #[test]
    fn every_shape_of_settings_comes_back_byte_for_byte() {
        let shapes = [
            "",
            "{}\n",
            "{\n  \"model\": \"opus\"\n}\n",
            "{ \"statusLine\": { \"type\": \"command\", \"command\": \"echo \\u0041\" }, \"x\": [1, {\"y\": \"}\"}] }",
            "{\"statusLine\": null}",
            "{\"statusLine\": {\"padding\": 2}}",
            "{\"statusLine\": {}}",
        ];
        for text in shapes {
            let (after, original) = install(text, wrap).unwrap();
            assert!(
                serde_json::from_str::<serde_json::Value>(&after).is_ok(),
                "{after}"
            );
            assert!(ours(&command(&after).unwrap()), "{after}");
            if let Original::Missing { .. } = original {
                continue;
            }
            assert_eq!(remove(&after, &original, ours).unwrap(), text, "{text}");
        }
        let (after, _) = install("{\"statusLine\": {\"command\": \"mine\"}}", wrap).unwrap();
        assert_eq!(command(&after).unwrap(), "sh r.sh 'mine'");
        assert!(install("[1]", wrap).is_none());
        assert!(install("{ not json", wrap).is_none());
    }
}
