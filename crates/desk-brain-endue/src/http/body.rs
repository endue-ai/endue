//! An answer as it arrives: its status, its content type and its body, sized or chunked, read whole,
//! as Server-Sent Events or line by line. A connection that is kept (https) serves the next request
//! once a body was read to its end, which `Events::over` sees to (ADR 0981).

use std::io::{self, BufRead, BufReader, Read};
use std::sync::Arc;

use serde_json::Value;

use super::rest::Aside;

/// A response whose body has not been read yet.
pub struct Response {
    pub status: u16,
    content_type: String,
    body: Box<dyn BufRead + Send>,
    /// Where the rest of the body is read, when its connection serves the next request once it was
    /// read to its end.
    kept: Option<Arc<Aside>>,
}

impl Response {
    /// An answer on a connection that is kept.
    pub(crate) fn kept(
        status: u16,
        content_type: String,
        body: Box<dyn BufRead + Send>,
        aside: Arc<Aside>,
    ) -> Self {
        Self {
            status,
            content_type,
            body,
            kept: Some(aside),
        }
    }

    pub fn is_event_stream(&self) -> bool {
        self.content_type.starts_with("text/event-stream")
    }

    /// The body as JSON; `Value::Null` when it is empty.
    pub fn json(mut self) -> io::Result<Value> {
        let mut bytes = Vec::new();
        self.body.read_to_end(&mut bytes)?;
        if bytes.iter().all(u8::is_ascii_whitespace) {
            return Ok(Value::Null);
        }
        serde_json::from_slice(&bytes).map_err(|e| io::Error::new(io::ErrorKind::InvalidData, e))
    }

    /// The body as text, for an answer that may not be JSON (an error page).
    pub fn text(mut self) -> io::Result<String> {
        let mut bytes = Vec::new();
        self.body.read_to_end(&mut bytes)?;
        Ok(String::from_utf8_lossy(&bytes).into_owned())
    }

    /// The body as it arrives, for one who hands it on unread.
    pub fn into_body(self) -> Box<dyn BufRead + Send> {
        self.body
    }

    /// The data of each Server-Sent Event, as it arrives.
    pub fn events(self) -> Events {
        Events {
            body: self.body,
            done: false,
            kept: self.kept,
        }
    }

    /// The body's non-empty lines, as they arrive: newline-delimited JSON, as Ollama streams it.
    pub fn lines(self) -> Lines {
        Lines {
            body: self.body,
            done: false,
        }
    }
}

pub(crate) fn read_response<R: BufRead + Send + 'static>(mut reader: R) -> io::Result<Response> {
    let mut line = String::new();
    if reader.read_line(&mut line)? == 0 {
        return Err(io::Error::new(
            io::ErrorKind::UnexpectedEof,
            "the connection closed without an answer",
        ));
    }
    let status = line
        .split_whitespace()
        .nth(1)
        .and_then(|code| code.parse().ok())
        .ok_or_else(|| invalid(format!("not an HTTP status line: {line:?}")))?;
    let (mut length, mut chunked, mut content_type) = (None, false, String::new());
    loop {
        line.clear();
        if reader.read_line(&mut line)? == 0 || line.trim().is_empty() {
            break;
        }
        if let Some((name, value)) = line.split_once(':') {
            let value = value.trim();
            match name.trim().to_ascii_lowercase().as_str() {
                "content-length" => length = value.parse::<u64>().ok(),
                "transfer-encoding" => chunked = value.eq_ignore_ascii_case("chunked"),
                "content-type" => content_type = value.to_ascii_lowercase(),
                _ => {}
            }
        }
    }
    let body: Box<dyn BufRead + Send> = if chunked {
        Box::new(BufReader::new(Chunked {
            inner: reader,
            left: 0,
            done: false,
        }))
    } else if let Some(length) = length {
        Box::new(reader.take(length))
    } else {
        Box::new(reader)
    };
    Ok(Response {
        status,
        content_type,
        body,
        kept: None,
    })
}

/// Decodes `Transfer-Encoding: chunked`. A body that stops before its last chunk is an error, so a
/// stream cut short is told apart from one that ended.
struct Chunked<R> {
    inner: R,
    left: u64,
    done: bool,
}

impl<R: BufRead> Read for Chunked<R> {
    fn read(&mut self, buf: &mut [u8]) -> io::Result<usize> {
        if self.done || buf.is_empty() {
            return Ok(0);
        }
        if self.left == 0 {
            let mut line = String::new();
            if self.inner.read_line(&mut line)? == 0 {
                return Err(cut_short());
            }
            let size = line.trim().split(';').next().unwrap_or_default();
            self.left = u64::from_str_radix(size, 16)
                .map_err(|_| invalid(format!("not a chunk size: {line:?}")))?;
            if self.left == 0 {
                // Trailers, then the empty line that ends the body.
                while self.inner.read_line(&mut line)? > 0 && !line.trim().is_empty() {
                    line.clear();
                }
                self.done = true;
                return Ok(0);
            }
        }
        let max = buf
            .len()
            .min(usize::try_from(self.left).unwrap_or(usize::MAX));
        let n = self.inner.read(&mut buf[..max])?;
        if n == 0 {
            return Err(cut_short());
        }
        self.left -= n as u64;
        if self.left == 0 {
            let mut crlf = String::new();
            self.inner.read_line(&mut crlf)?;
        }
        Ok(n)
    }
}

/// Server-Sent Events: each item is one event's data lines, joined with newlines.
pub struct Events {
    body: Box<dyn BufRead + Send>,
    done: bool,
    kept: Option<Arc<Aside>>,
}

impl Events {
    /// The answer said it is whole before its body ended, as a chat completion's `[DONE]` does. What
    /// is left of the body is read aside, so the next request finds the connection open; dropped
    /// here instead, the next one would open its own. Nobody waits for it.
    pub fn over(self) {
        if let Some(aside) = self.kept.filter(|_| !self.done) {
            aside.read(self.body);
        }
    }
}

impl Iterator for Events {
    type Item = io::Result<String>;

    fn next(&mut self) -> Option<Self::Item> {
        if self.done {
            return None;
        }
        let mut data: Option<String> = None;
        loop {
            let mut line = String::new();
            match self.body.read_line(&mut line) {
                Err(e) => {
                    self.done = true;
                    return Some(Err(e));
                }
                Ok(0) => {
                    self.done = true;
                    return data.map(Ok);
                }
                Ok(_) => {}
            }
            let line = line.trim_end_matches(['\r', '\n']);
            if line.is_empty() {
                if let Some(data) = data.take() {
                    return Some(Ok(data));
                }
            } else if let Some(rest) = line.strip_prefix("data:") {
                let rest = rest.strip_prefix(' ').unwrap_or(rest);
                match &mut data {
                    Some(data) => {
                        data.push('\n');
                        data.push_str(rest);
                    }
                    None => data = Some(rest.to_owned()),
                }
            }
        }
    }
}

/// The body's lines without their line endings; empty lines are skipped. A read error ends them.
pub struct Lines {
    body: Box<dyn BufRead + Send>,
    done: bool,
}

impl Iterator for Lines {
    type Item = io::Result<String>;

    fn next(&mut self) -> Option<Self::Item> {
        while !self.done {
            let mut line = String::new();
            match self.body.read_line(&mut line) {
                Err(e) => {
                    self.done = true;
                    return Some(Err(e));
                }
                Ok(0) => self.done = true,
                Ok(_) => {}
            }
            let line = line.trim_end_matches(['\r', '\n']);
            if !line.trim().is_empty() {
                return Some(Ok(line.to_owned()));
            }
        }
        None
    }
}

fn cut_short() -> io::Error {
    io::Error::new(
        io::ErrorKind::UnexpectedEof,
        "the body ended before its last chunk",
    )
}

fn invalid(message: String) -> io::Error {
    io::Error::new(io::ErrorKind::InvalidData, message)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn response(raw: &str) -> Response {
        read_response(io::Cursor::new(raw.as_bytes().to_vec())).unwrap()
    }

    #[test]
    fn reads_chunked_event_streams() {
        let response = response(
            "HTTP/1.1 200 OK\r\nContent-Type: text/event-stream\r\nTransfer-Encoding: chunked\r\n\r\n\
             a\r\ndata: {}\n\n\r\n11\r\ndata: a\ndata: b\n\n\r\n0\r\n\r\n",
        );
        assert!(response.is_event_stream());
        let events: Vec<String> = response.events().map(Result::unwrap).collect();
        assert_eq!(events, ["{}", "a\nb"]);
    }

    #[test]
    fn reads_chunked_lines() {
        let response = response(
            "HTTP/1.1 200 OK\r\nTransfer-Encoding: chunked\r\n\r\n\
             3\r\n{}\n\r\n9\r\n\n{\"a\":1}\n\r\n0\r\n\r\n",
        );
        assert_eq!(response.status, 200);
        let lines: Vec<String> = response.lines().map(Result::unwrap).collect();
        assert_eq!(lines, ["{}", "{\"a\":1}"]);
    }

    #[test]
    fn a_chunked_body_cut_short_is_an_error() {
        let response =
            response("HTTP/1.1 200 OK\r\nTransfer-Encoding: chunked\r\n\r\n3\r\n{}\n\r\n");
        let lines: Vec<io::Result<String>> = response.lines().collect();
        assert_eq!(lines.len(), 2);
        assert_eq!(
            lines[1].as_ref().unwrap_err().kind(),
            io::ErrorKind::UnexpectedEof
        );
    }

    #[test]
    fn reads_sized_json_and_text() {
        let raw = "HTTP/1.1 409 Conflict\r\ncontent-length: 2\r\n\r\n{}trailing";
        assert_eq!(response(raw).status, 409);
        assert_eq!(response(raw).json().unwrap(), serde_json::json!({}));
        assert_eq!(response(raw).text().unwrap(), "{}");
    }
}
