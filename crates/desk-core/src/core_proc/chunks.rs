//! A process's output per stream as text (`proc.output`): a character split across two reads
//! waits for its other half; bytes that are not UTF-8 go out as base64.

use std::collections::HashMap;

use base64::Engine as _;
use desk_bridge::Encoding;
use desk_sys::proc::Stream;

/// Output per stream as text: a character split across two reads waits for its other half; bytes
/// that are not UTF-8 go out as base64, with whatever waited before them.
#[derive(Default)]
pub(super) struct Chunks {
    pending: HashMap<Stream, Vec<u8>>,
}

impl Chunks {
    pub(super) fn push(&mut self, stream: Stream, bytes: &[u8]) -> Option<(String, Encoding)> {
        let mut buffer = self.pending.remove(&stream).unwrap_or_default();
        buffer.extend_from_slice(bytes);
        match String::from_utf8(buffer) {
            Ok(text) => (!text.is_empty()).then_some((text, Encoding::Utf8)),
            Err(err) if err.utf8_error().error_len().is_none() => {
                let valid = err.utf8_error().valid_up_to();
                let mut bytes = err.into_bytes();
                self.pending.insert(stream, bytes.split_off(valid));
                let text = String::from_utf8(bytes).ok()?;
                (!text.is_empty()).then_some((text, Encoding::Utf8))
            }
            Err(err) => Some((
                base64::engine::general_purpose::STANDARD.encode(err.into_bytes()),
                Encoding::Base64,
            )),
        }
    }

    /// Bytes still waiting when the process ended, as base64.
    pub(super) fn flush(&mut self) -> Vec<(Stream, String)> {
        let mut rest: Vec<(Stream, String)> = self
            .pending
            .drain()
            .filter(|(_, bytes)| !bytes.is_empty())
            .map(|(stream, bytes)| {
                (
                    stream,
                    base64::engine::general_purpose::STANDARD.encode(bytes),
                )
            })
            .collect();
        rest.sort_by_key(|(stream, _)| format!("{stream:?}"));
        rest
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_character_split_across_reads_waits_for_its_other_half() {
        let mut chunks = Chunks::default();
        let euro = "€".as_bytes();
        assert_eq!(
            chunks.push(Stream::Stdout, &[b'a', euro[0]]),
            Some(("a".to_owned(), Encoding::Utf8))
        );
        assert_eq!(
            chunks.push(Stream::Stderr, b"b"),
            Some(("b".to_owned(), Encoding::Utf8)),
            "streams are kept apart"
        );
        assert_eq!(
            chunks.push(Stream::Stdout, &euro[1..]),
            Some(("€".to_owned(), Encoding::Utf8))
        );
        assert_eq!(chunks.push(Stream::Stdout, &euro[..1]), None);
        assert!(chunks.push(Stream::Pty, b"").is_none());
        assert_eq!(chunks.flush(), vec![(Stream::Stdout, "4g==".to_owned())]);
    }

    #[test]
    fn bytes_that_are_not_utf8_go_out_as_base64() {
        let mut chunks = Chunks::default();
        assert_eq!(
            chunks.push(Stream::Pty, &[0xff, 0x00]),
            Some(("/wA=".to_owned(), Encoding::Base64))
        );
        assert_eq!(
            chunks.push(Stream::Pty, b"ok"),
            Some(("ok".to_owned(), Encoding::Utf8)),
            "a bad chunk does not poison the stream"
        );
    }
}
