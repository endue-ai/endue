//! The little HTTP/1.1 the phone page needs: one request per connection, a request line, headers
//! (16 KiB at most) and a body by Content-Length (64 KiB at most), then one answer and the
//! connection closes, or a stream of chunks that ends when the page or the desk ends it.

use std::io::{self, BufRead, BufReader, Read, Write};
use std::net::TcpStream;
use std::time::{Duration, Instant};

/// The most bytes of request line and headers.
pub const MAX_HEAD: usize = 16 * 1024;
/// The most bytes of a request body.
pub const MAX_BODY: usize = 64 * 1024;

/// One request.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Request {
    pub method: String,
    /// The path without its query.
    pub path: String,
    /// Header names in lowercase, as they came.
    pub headers: Vec<(String, String)>,
    pub body: Vec<u8>,
}

impl Request {
    /// The first value of header `name` (lowercase).
    pub fn header(&self, name: &str) -> Option<&str> {
        self.headers
            .iter()
            .find(|(n, _)| n == name)
            .map(|(_, v)| v.as_str())
    }
}

/// Why a request could not be read.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Unread {
    /// Not HTTP/1.x, a header without a colon, a bad length.
    Malformed,
    /// Headers or body over their limit.
    TooLarge,
    /// The connection ended or stalled first.
    Gone,
}

/// A stream read until a moment: each read waits only for what is left of the time, so a peer that
/// sends a byte now and then cannot hold the connection past it.
struct Until<'a> {
    stream: &'a TcpStream,
    until: Instant,
}

impl Read for Until<'_> {
    fn read(&mut self, buf: &mut [u8]) -> io::Result<usize> {
        let left = self.until.saturating_duration_since(Instant::now());
        if left.is_zero() {
            return Err(io::ErrorKind::TimedOut.into());
        }
        self.stream.set_read_timeout(Some(left))?;
        self.stream.read(buf)
    }
}

/// Read one request from `stream`, all of it within `within`.
pub fn read(stream: &TcpStream, within: Duration) -> Result<Request, Unread> {
    let most = u64::try_from(MAX_HEAD + MAX_BODY + 1).unwrap_or(u64::MAX);
    let until = Instant::now() + within;
    let mut reader = BufReader::new(Until { stream, until }.take(most));
    let mut head = 0;
    let mut line = String::new();
    let mut next = |reader: &mut BufReader<_>, line: &mut String| -> Result<(), Unread> {
        line.clear();
        let read = reader.read_line(line).map_err(|_| Unread::Gone)?;
        head += read;
        if head > MAX_HEAD {
            return Err(Unread::TooLarge);
        }
        if read == 0 || !line.ends_with('\n') {
            return Err(Unread::Gone);
        }
        Ok(())
    };
    next(&mut reader, &mut line)?;
    let mut parts = line.trim_end().split(' ');
    let (Some(method), Some(target), Some(version), None) =
        (parts.next(), parts.next(), parts.next(), parts.next())
    else {
        return Err(Unread::Malformed);
    };
    if !version.starts_with("HTTP/1.") || !target.starts_with('/') || method.is_empty() {
        return Err(Unread::Malformed);
    }
    let path = target.split(['?', '#']).next().unwrap_or("/").to_owned();
    let method = method.to_owned();
    let mut headers = Vec::new();
    loop {
        next(&mut reader, &mut line)?;
        let text = line.trim_end_matches(['\r', '\n']);
        if text.is_empty() {
            break;
        }
        let (name, value) = text.split_once(':').ok_or(Unread::Malformed)?;
        headers.push((name.trim().to_ascii_lowercase(), value.trim().to_owned()));
    }
    let length = match headers.iter().find(|(n, _)| n == "content-length") {
        Some((_, value)) => value.parse::<usize>().map_err(|_| Unread::Malformed)?,
        None => 0,
    };
    if headers.iter().any(|(n, _)| n == "transfer-encoding") {
        return Err(Unread::Malformed);
    }
    if length > MAX_BODY {
        return Err(Unread::TooLarge);
    }
    let mut body = vec![0; length];
    reader.read_exact(&mut body).map_err(|_| Unread::Gone)?;
    Ok(Request {
        method,
        path,
        headers,
        body,
    })
}

/// The reason phrase of a status the page uses.
fn reason(status: u16) -> &'static str {
    match status {
        200 => "OK",
        204 => "No Content",
        400 => "Bad Request",
        401 => "Unauthorized",
        403 => "Forbidden",
        404 => "Not Found",
        405 => "Method Not Allowed",
        409 => "Conflict",
        413 => "Content Too Large",
        503 => "Service Unavailable",
        _ => "Internal Server Error",
    }
}

/// Headers every answer carries: nothing cached, nothing sniffed, no referrer, no frames.
const ALWAYS: &str = "Cache-Control: no-store\r\nX-Content-Type-Options: nosniff\r\nReferrer-Policy: no-referrer\r\nX-Frame-Options: DENY\r\nConnection: close\r\n";

/// Write a whole answer and flush it.
pub fn answer(
    mut stream: &TcpStream,
    status: u16,
    content_type: &str,
    extra: &[(&str, &str)],
    body: &[u8],
) -> io::Result<()> {
    let mut head = format!(
        "HTTP/1.1 {status} {}\r\nContent-Type: {content_type}\r\nContent-Length: {}\r\n{ALWAYS}",
        reason(status),
        body.len()
    );
    for (name, value) in extra {
        head.push_str(&format!("{name}: {value}\r\n"));
    }
    head.push_str("\r\n");
    stream.write_all(head.as_bytes())?;
    stream.write_all(body)?;
    stream.flush()
}

/// Begin a stream of chunks; each [`chunk`] then sends one, and [`end`] the last.
pub fn begin_chunks(mut stream: &TcpStream, content_type: &str) -> io::Result<()> {
    let head = format!(
        "HTTP/1.1 200 OK\r\nContent-Type: {content_type}\r\nTransfer-Encoding: chunked\r\n{ALWAYS}\r\n"
    );
    stream.write_all(head.as_bytes())?;
    stream.flush()
}

/// Send one chunk.
pub fn chunk(mut stream: &TcpStream, bytes: &[u8]) -> io::Result<()> {
    if bytes.is_empty() {
        return Ok(());
    }
    stream.write_all(format!("{:x}\r\n", bytes.len()).as_bytes())?;
    stream.write_all(bytes)?;
    stream.write_all(b"\r\n")?;
    stream.flush()
}

/// End a stream of chunks.
pub fn end(mut stream: &TcpStream) -> io::Result<()> {
    stream.write_all(b"0\r\n\r\n")?;
    stream.flush()
}
