//! What a page's post to the desk is, without reading the rest of it. Every post of every page comes
//! by the main thread, and most are bridge calls and their answers, up to megabytes of JSON.

use std::borrow::Cow;

use serde::Deserialize;
use serde_json::Value;

/// A post's `type`, empty without one; serde passes over every other value without keeping it.
#[derive(Deserialize)]
struct Head<'a> {
    #[serde(borrow, default, rename = "type")]
    kind: Cow<'a, str>,
}

/// The `type` of the post `text`, as JSON reads it: an escaped spelling reads the same, and the last
/// of two wins, as in the page that hears it.
pub fn kind(text: &str) -> Option<Cow<'_, str>> {
    if !text.trim_start().starts_with('{') {
        return None;
    }
    match serde_json::from_str::<Head>(text) {
        Ok(head) => Some(head.kind).filter(|kind| !kind.is_empty()),
        // Two types, or one that is no string.
        Err(_) => {
            let value: Value = serde_json::from_str(text).ok()?;
            let kind = value.get("type")?.as_str()?;
            Some(Cow::Owned(kind.to_owned()))
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_posts_type_is_read_as_the_page_that_hears_it_reads_it() {
        for (text, expected) in [
            (
                r#"{"type":"desk:calls","calls":[{"type":"desk:key"}]}"#,
                Some("desk:calls"),
            ),
            (
                r#" {"calls":[1,{"a":"}"}],"type":"desk:calls"}"#,
                Some("desk:calls"),
            ),
            (r#"{"type":"desk\u003akey"}"#, Some("desk:key")),
            (
                r#"{"type":"desk:calls","type":"desk:key"}"#,
                Some("desk:key"),
            ),
            (r#"{"type":1,"type":"desk:key"}"#, Some("desk:key")),
            (r#"{"type":"desk:key","type":1}"#, None),
            (r#"{"type":null}"#, None),
            (r#"{"kind":"desk:key"}"#, None),
            (r#"["desk:key"]"#, None),
            (r#""desk:key""#, None),
            (r#"{"type":"desk:key""#, None),
            ("", None),
        ] {
            assert_eq!(kind(text).as_deref(), expected, "{text}");
        }
    }

    #[test]
    fn the_type_is_the_texts_own_so_nothing_is_copied() {
        let text = format!(
            r#"{{"type":"desk:calls","calls":"{}"}}"#,
            "x".repeat(1 << 20)
        );
        assert!(matches!(kind(&text), Some(Cow::Borrowed("desk:calls"))));
    }
}
