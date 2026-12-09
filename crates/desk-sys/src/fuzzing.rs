//! What must hold for any bytes this crate reads from outside (#927). The property tests check it
//! here, and the fuzz targets in `fuzz/` as they search for bytes it does not hold for.

use std::io::{self, Read};
use std::sync::{Arc, Mutex};

use crate::net::{proxy, sse};
use crate::proc::conpty;

/// What a stream is cut into pieces of, to be read as it is whole.
const PIECES: [usize; 4] = [1, 2, 3, 7];

/// An event stream, cut anywhere.
pub fn event_stream(bytes: &[u8]) {
    let read = |size| {
        let mut events = Vec::new();
        let mut parser = sse::parse::Parser::new("");
        let mut parts = bytes.chunks(size);
        let read = parts.try_for_each(|part| parser.feed(part, &mut |event| events.push(event)));
        (events, read)
    };
    let whole = read(bytes.len().max(1));
    for size in PIECES {
        assert_eq!(read(size), whole);
    }
    // A byte that is no UTF-8 is read as the three of U+FFFD, and an event without a name has one.
    let held = whole.0.iter().map(|event| match event {
        sse::Event::Message(message) => {
            assert!(message.id.len() <= 8 << 10, "an id goes with every event");
            message.event.len() + message.data.len()
        }
        _ => 0,
    });
    assert!(held.sum::<usize>() <= 8 * bytes.len());
}

/// What a proxy script answers.
pub fn proxy_answer(bytes: &[u8]) {
    let answer = String::from_utf8_lossy(bytes);
    let read = match proxy::pac::parse(&answer) {
        Ok(proxy::Route::Direct) => String::new(),
        Ok(proxy::Route::Proxy(url)) => {
            assert!(url::Url::parse(&url).is_ok(), "{url}");
            url
        }
        Err(why) => why.to_string(),
    };
    // No larger than the answer, but for words of the desk's own, and for a character that is
    // written longer, as six.
    assert!(read.len() <= 6 * answer.len() + 256, "{read}");
}

/// A console's output, cut anywhere: all of it but the first question of where its cursor is, which is
/// answered.
pub fn console(bytes: &[u8]) {
    let asked = bytes.windows(4).position(|four| four == conpty::QUERY);
    let (left, answer) = match asked {
        Some(at) => ([&bytes[..at], &bytes[at + 4..]].concat(), conpty::ANSWER),
        None => (bytes.to_vec(), &b""[..]),
    };
    for size in PIECES.into_iter().chain([bytes.len().max(1)]) {
        let input = Arc::new(Mutex::new(Vec::new()));
        let mut console = conpty::Handshake::new(Pieces { bytes, size }, Arc::clone(&input));
        let (mut output, mut buf) = (Vec::new(), vec![0; size]);
        loop {
            match console.read(&mut buf).expect("bytes") {
                0 => break,
                n => output.extend_from_slice(&buf[..n]),
            }
        }
        assert_eq!(output, left);
        assert_eq!(*input.lock().expect("no panic"), answer);
    }
}

/// `bytes`, at most `size` at a time.
struct Pieces<'a> {
    bytes: &'a [u8],
    size: usize,
}

impl Read for Pieces<'_> {
    fn read(&mut self, buf: &mut [u8]) -> io::Result<usize> {
        let n = self.size.min(buf.len());
        self.bytes.read(&mut buf[..n])
    }
}

#[cfg(test)]
#[path = "../../../fuzz/properties.rs"]
pub mod properties;

#[cfg(test)]
mod tests {
    use super::properties::{hold, in_time};

    #[test]
    fn any_event_stream_is_read() {
        let streams = [
            "\u{FEFF}data: a\n\ndata: b\r\n\r\ndata: c\r\r",
            ": comment\nevent: added\nid: 7\nretry: 1500\ndata: one\ndata: two\n\n",
            "id: a\0b\ndata\n\nfoo: bar\nretry: 1x\ndata:\n\n",
        ];
        hold(&streams, super::event_stream);
    }

    #[test]
    fn a_long_event_stream_is_read_in_time() {
        let unfinished = format!("data: {}", "a".repeat(1 << 20));
        let lines = "data\n".repeat(1 << 18);
        let id = format!("id: {}\n{}", "7".repeat(1 << 20), "data\n\n".repeat(8));
        in_time(move || [unfinished, lines, id].map(|long| super::event_stream(long.as_bytes())));
    }

    #[test]
    fn any_answer_of_a_proxy_script_is_read() {
        let answers = [
            "DIRECT",
            "PROXY proxy.example:8080; DIRECT",
            "HTTPS [::1]:443",
            "socks5 10.0.0.1:1080;SOCKS a:1",
        ];
        hold(&answers, super::proxy_answer);
    }

    #[test]
    fn any_output_of_a_console_is_read() {
        let outputs = [
            "\x1b[6nready",
            "\x1b[?9001h\x1b[6na\x1b[6nb",
            "abc\x1b[1mdef\x1b[",
        ];
        hold(&outputs, super::console);
        let escapes = "\x1b".repeat(1 << 18);
        in_time(move || super::console(escapes.as_bytes()));
    }
}
