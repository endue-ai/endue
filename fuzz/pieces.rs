//! A stream that comes in pieces, which must be read as it is whole (#927). The `src/fuzzing.rs` of the
//! crates that read one include this file.

use std::io::{self, Read};

/// A stream: one piece each time it is read.
pub struct Pieces<'a> {
    left: &'a [u8],
    next: usize,
    then: usize,
}

/// `bytes` whole, then cut in several ways: in two at a place the bytes say, and into small pieces.
pub fn cut(bytes: &[u8]) -> impl Iterator<Item = Pieces<'_>> {
    let sum: usize = bytes.iter().map(|&byte| usize::from(byte)).sum();
    let (all, place) = (bytes.len().max(1), (sum % (bytes.len() + 1)).max(1));
    let ways = [(all, all), (place, all), (1, 1), (2, 2), (3, 3), (7, 7)];
    ways.into_iter().map(move |(next, then)| Pieces {
        left: bytes,
        next,
        then,
    })
}

impl Read for Pieces<'_> {
    fn read(&mut self, buf: &mut [u8]) -> io::Result<usize> {
        let most = self.next.min(buf.len());
        let n = self.left.read(&mut buf[..most])?;
        self.next -= n;
        if self.next == 0 {
            self.next = self.then;
        }
        Ok(n)
    }
}
