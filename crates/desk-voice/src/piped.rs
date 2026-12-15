//! Her local and system voices sent to the desk instead of the device (ADR 0759): the desk plays
//! them through `audio.play`, so an echo capture can take her voice out of the microphone and the
//! person can cut in over her (ADR 0610). The local helper started with `--pipe` prints each piece
//! as it makes it (`pcm <base64 of mono LINEAR16>`, 24 kHz); the Mac's system voice renders the line
//! to a WAV file, read here and sent in pieces once it is written.

use base64::Engine as _;
use std::{fs, path::Path};

/// Where a piped line's samples go: its request's id, base64 of mono LINEAR16, and their rate.
pub(crate) type Pcm = dyn Fn(&str, &str, u32) + Send + Sync;

/// The argument that has the local helper print its samples instead of playing them.
pub(crate) const PIPE_ARG: &str = "--pipe";
/// The rate the local helper makes her voice at.
pub(crate) const HELPER_RATE: u32 = 24_000;
/// A piece of a rendered line, in seconds: well under `audio.play`'s ten.
const PIECE_SECONDS: usize = 1;

/// The base64 a line of the helper carries when it is a piece of her voice.
pub(crate) fn piece(line: &str) -> Option<&str> {
    line.strip_prefix("pcm ").filter(|data| !data.is_empty())
}

fn u16_at(bytes: &[u8], at: usize) -> Option<u16> {
    Some(u16::from_le_bytes(bytes.get(at..at + 2)?.try_into().ok()?))
}

fn u32_at(bytes: &[u8], at: usize) -> Option<u32> {
    Some(u32::from_le_bytes(bytes.get(at..at + 4)?.try_into().ok()?))
}

/// The rate and the mono 16-bit PCM samples of a WAV file's bytes; none for any other file. Chunks
/// other than `fmt ` and `data` (Apple's `FLLR` padding, `LIST`) are passed over.
pub(crate) fn wav_samples(bytes: &[u8]) -> Option<(u32, &[u8])> {
    if bytes.get(0..4)? != b"RIFF" || bytes.get(8..12)? != b"WAVE" {
        return None;
    }
    let mut at = 12;
    let mut rate = None;
    while at + 8 <= bytes.len() {
        let id = bytes.get(at..at + 4)?;
        let size = usize::try_from(u32_at(bytes, at + 4)?).ok()?;
        let body = at + 8;
        let end = body.checked_add(size)?;
        match id {
            b"fmt " => {
                let (format, channels) = (u16_at(bytes, body)?, u16_at(bytes, body + 2)?);
                let bits = u16_at(bytes, body + 14)?;
                if format != 1 || channels != 1 || bits != 16 {
                    return None;
                }
                rate = Some(u32_at(bytes, body + 4)?);
            }
            b"data" => {
                let data = bytes.get(body..end.min(bytes.len()))?;
                let even = data.len() - data.len() % 2;
                return Some((rate?, &data[..even]));
            }
            _ => {}
        }
        // Chunks are padded to an even size.
        at = end + size % 2;
    }
    None
}

/// The rendered line at `path` sent to `pcm` as `id`'s, in pieces; the file is removed. False when
/// it could not be read or is not a 16-bit mono WAV.
pub(crate) fn send_rendered(path: &Path, id: &str, pcm: &Pcm) -> bool {
    let bytes = fs::read(path);
    let _ = fs::remove_file(path);
    let Ok(bytes) = bytes else { return false };
    let Some((rate, data)) = wav_samples(&bytes) else {
        return false;
    };
    let step = usize::try_from(rate).unwrap_or(usize::MAX) * PIECE_SECONDS * 2;
    for chunk in data.chunks(step.max(2)) {
        pcm(
            id,
            &base64::engine::general_purpose::STANDARD.encode(chunk),
            rate,
        );
    }
    true
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::{Arc, Mutex};

    /// A WAV of `samples` at `rate`, with `extra` chunks before its data, as the Mac's `say` writes.
    fn wav(
        rate: u32,
        channels: u16,
        bits: u16,
        extra: &[(&[u8; 4], usize)],
        samples: &[i16],
    ) -> Vec<u8> {
        let mut body = Vec::new();
        body.extend_from_slice(b"WAVE");
        body.extend_from_slice(b"fmt ");
        body.extend_from_slice(&16u32.to_le_bytes());
        body.extend_from_slice(&1u16.to_le_bytes());
        body.extend_from_slice(&channels.to_le_bytes());
        body.extend_from_slice(&rate.to_le_bytes());
        body.extend_from_slice(&(rate * 2).to_le_bytes());
        body.extend_from_slice(&2u16.to_le_bytes());
        body.extend_from_slice(&bits.to_le_bytes());
        for (id, size) in extra {
            body.extend_from_slice(*id);
            body.extend_from_slice(&u32::try_from(*size).unwrap().to_le_bytes());
            body.extend(std::iter::repeat_n(0u8, size + size % 2));
        }
        body.extend_from_slice(b"data");
        body.extend_from_slice(&u32::try_from(samples.len() * 2).unwrap().to_le_bytes());
        for s in samples {
            body.extend_from_slice(&s.to_le_bytes());
        }
        let mut out = b"RIFF".to_vec();
        out.extend_from_slice(&u32::try_from(body.len()).unwrap().to_le_bytes());
        out.extend(body);
        out
    }

    #[test]
    fn a_wav_gives_its_mono_samples_past_chunks_it_does_not_read() {
        let samples = [1i16, -2, 3, i16::MAX];
        let bytes = wav(24_000, 1, 16, &[(b"FLLR", 4043), (b"LIST", 26)], &samples);
        let (rate, data) = wav_samples(&bytes).unwrap();
        assert_eq!(rate, 24_000);
        assert_eq!(data, [1, 0, 254, 255, 3, 0, 255, 127]);
        assert!(
            wav_samples(&wav(24_000, 2, 16, &[], &samples)).is_none(),
            "stereo"
        );
        assert!(
            wav_samples(&wav(24_000, 1, 8, &[], &samples)).is_none(),
            "8 bits"
        );
        assert!(wav_samples(b"RIFF\0\0\0\0WAVE").is_none(), "no data");
        assert!(wav_samples(b"not a wav at all").is_none());
    }

    #[test]
    fn a_rendered_line_goes_in_pieces_of_a_second_and_its_file_goes() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("line.wav");
        let samples: Vec<i16> = (0..2500).map(|i| i16::try_from(i % 100).unwrap()).collect();
        fs::write(&path, wav(1000, 1, 16, &[(b"FLLR", 10)], &samples)).unwrap();
        let sent = Arc::new(Mutex::new(Vec::new()));
        let into = Arc::clone(&sent);
        let pcm = move |id: &str, data: &str, rate: u32| {
            let bytes = base64::engine::general_purpose::STANDARD
                .decode(data)
                .unwrap();
            into.lock()
                .unwrap()
                .push((id.to_owned(), bytes.len() / 2, rate));
        };
        assert!(send_rendered(&path, "r1", &pcm));
        assert_eq!(
            *sent.lock().unwrap(),
            [
                ("r1".into(), 1000, 1000),
                ("r1".into(), 1000, 1000),
                ("r1".into(), 500, 1000)
            ]
        );
        assert!(!path.exists());
        assert!(!send_rendered(&path, "r2", &pcm), "nothing to read");
    }

    #[test]
    fn only_a_pcm_line_with_data_is_a_piece() {
        assert_eq!(piece("pcm AAEC"), Some("AAEC"));
        assert_eq!(piece("pcm "), None);
        assert_eq!(piece("playing"), None);
        assert_eq!(piece("done"), None);
    }
}
