//! What must hold for any bytes on a native app's surface connection (#927). The property tests check
//! it here, and the fuzz target in `fuzz/` as it searches for bytes it does not hold for.

use std::io::{self, ErrorKind, Read};

use serde::Serialize;

use crate::native::lines::{LineReader, MOST_LINE, Next, compositor_message, surface_message};

/// An app's lines, or the desk's, cut anywhere: up to the first that is refused.
pub fn lines(bytes: &[u8]) {
    let whole = read(bytes, bytes.len().max(1));
    for size in [1, 2, 3, 7] {
        assert_eq!(read(bytes, size), whole);
    }
    for line in &whole.0 {
        assert!(line.len() < MOST_LINE);
        let desks = compositor_message(line).map(|message| written(&message));
        let apps = surface_message(line).map(|message| written(&message));
        // No larger than its line: a character may be written longer, as six.
        for message in [desks, apps].into_iter().flatten() {
            assert!(message <= 6 * line.len());
        }
    }
}

fn written(message: &impl Serialize) -> usize {
    serde_json::to_vec(message).expect("JSON").len()
}

/// The lines of `bytes` that come `size` at a time, with a wait before each, and why no more.
fn read(bytes: &[u8], size: usize) -> (Vec<String>, Option<ErrorKind>) {
    let mut reader = LineReader::new(Pieces {
        bytes,
        size,
        waited: false,
    });
    let mut lines = Vec::new();
    loop {
        match reader.next_line() {
            Ok(Next::Line(line)) => lines.push(line),
            Ok(Next::Idle) => {}
            Ok(Next::Closed) => return (lines, None),
            Err(why) => return (lines, Some(why.kind())),
        }
    }
}

struct Pieces<'a> {
    bytes: &'a [u8],
    size: usize,
    waited: bool,
}

impl Read for Pieces<'_> {
    fn read(&mut self, buf: &mut [u8]) -> io::Result<usize> {
        self.waited = !self.waited;
        if self.waited {
            return Err(ErrorKind::WouldBlock.into());
        }
        let n = self.size.min(buf.len());
        self.bytes.read(&mut buf[..n])
    }
}

#[cfg(test)]
#[path = "../../../fuzz/properties.rs"]
pub mod properties;

#[cfg(test)]
mod tests {
    use super::properties::{hold, in_time, vectors};

    #[test]
    fn any_lines_of_a_native_app_are_read() {
        let kinds = ["CompositorMessage", "SurfaceMessage"];
        let mut lines = vectors("surface/v0/vectors/valid", &kinds);
        lines.iter_mut().for_each(|line| line.push(b'\n'));
        let all = lines[..8].concat();
        lines.push(all);
        hold(&lines, super::lines);
    }

    #[test]
    fn a_long_line_is_read_in_time() {
        let long = "x".repeat(2 * super::MOST_LINE);
        let nested = "[".repeat(super::MOST_LINE - 1) + "\n";
        in_time(move || [long, nested].map(|line| super::lines(line.as_bytes())));
    }
}
