//! What must hold for any bytes on a native app's surface connection (#927). The property tests check
//! it here, and the fuzz target in `fuzz/` as it searches for bytes it does not hold for.

use std::io::{self, ErrorKind, Read};

use serde::Serialize;

use crate::native::lines::{LineReader, MOST_LINE, Next, compositor_message, surface_message};
use pieces::{Pieces, cut};

#[path = "../../../fuzz/pieces.rs"]
mod pieces;

/// An app's lines, or the desk's, cut anywhere: up to the first that is refused.
pub fn lines(bytes: &[u8]) {
    let mut reads = cut(bytes).map(read);
    let whole = reads.next().expect("the stream whole");
    reads.for_each(|read| assert_eq!(read, whole));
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

/// The lines of a stream with a wait before each piece, and why there are no more.
fn read(stream: Pieces<'_>) -> (Vec<String>, Option<ErrorKind>) {
    let mut reader = LineReader::new(Waits(stream, false));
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

/// A stream, and whether it waited for the piece that is next.
struct Waits<'a>(Pieces<'a>, bool);

impl Read for Waits<'_> {
    fn read(&mut self, buf: &mut [u8]) -> io::Result<usize> {
        self.1 = !self.1;
        if self.1 {
            return Err(ErrorKind::WouldBlock.into());
        }
        self.0.read(buf)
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
