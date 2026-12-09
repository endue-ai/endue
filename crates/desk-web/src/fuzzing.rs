//! What must hold for any text a page sends (#927). The property tests check it here, and the fuzz
//! targets in `fuzz/` as they search for text it does not hold for.

use serde_json::json;

use crate::file_urls::{MAX_PART, MAX_WHOLE, Part, plan};
use crate::wire::Call;

/// A message from a page's `window.__deskNative`.
pub fn message(bytes: &[u8]) {
    let text = String::from_utf8_lossy(bytes);
    let read = match Call::parse(&text) {
        Ok(Call { id, cmd, args }) => json!([id, cmd, args]).to_string(),
        Err(why) => why,
    };
    // No larger than the text, but for words of the desk's own, and for a character that is written
    // longer, as six.
    assert!(read.len() <= 6 * text.len() + 4096, "{read}");
}

/// A request's `Range` header, for files of any size.
pub fn range(bytes: &[u8]) {
    let header = String::from_utf8_lossy(bytes);
    for size in [0, 1, 100, MAX_PART, MAX_WHOLE, MAX_WHOLE + 1, u64::MAX] {
        match plan(Some(&header), size) {
            Part::Whole => assert!(size <= MAX_WHOLE),
            Part::Range { start, end } => {
                assert!(start <= end && end < size && end - start < MAX_PART);
            }
            Part::Unsatisfiable => {}
        }
    }
}

#[cfg(test)]
#[path = "../../../fuzz/properties.rs"]
pub mod properties;

#[cfg(test)]
mod tests {
    use super::properties::{hold, in_time};

    #[test]
    fn any_message_of_a_page_is_read() {
        let calls = [
            r#"{"id":7,"cmd":"desk_ready","args":{"status":"desk ready"}}"#,
            r#"{"id":18446744073709551615,"cmd":"bridge_call","args":[1.5e300,null,"\u0000"]}"#,
            r#"{"id":1,"cmd":"desk_start"}"#,
        ];
        hold(&calls, super::message);
        let nested = format!(r#"{{"id":1,"cmd":"x","args":{}"#, "[".repeat(1 << 20));
        in_time(move || super::message(nested.as_bytes()));
    }

    #[test]
    fn any_range_is_read() {
        let headers = [
            "bytes=10-19",
            "Bytes = 10 - 19",
            "bytes=90-",
            "bytes=-5",
            "bytes=0-1,5-9",
            "bytes=18446744073709551615-18446744073709551615",
        ];
        hold(&headers, super::range);
    }
}
