//! A small HTTP/1.1 client on std's TcpStream: one request per connection, JSON bodies, chunked or
//! sized responses read whole, as Server-Sent Events or line by line (`body.rs`). An https endpoint
//! goes over TLS instead, on connections that are kept (`tls.rs`). The local brains' Ollama and
//! OpenAI-compatible servers use it too.

mod body;
mod rest;
mod until;

use std::io::{self, BufReader, Write};
use std::net::{TcpStream, ToSocketAddrs};
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;

use serde_json::Value;

use body::read_response;
pub use body::{Events, Lines, Response};
pub(crate) use rest::Aside;

pub(crate) const USER_AGENT: &str = "endue";

const CONNECT_TIMEOUT: Duration = Duration::from_secs(3);
/// How long a response may stay silent; turn streams send events well within it.
const READ_TIMEOUT: Duration = Duration::from_secs(60);

/// Where a brain lives: `http://host:port/prefix` or `https://host:port/prefix`.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Endpoint {
    secure: bool,
    host: String,
    port: u16,
    prefix: String,
}

impl Endpoint {
    pub fn parse(base_url: &str) -> Result<Self, String> {
        if base_url
            .bytes()
            .any(|byte| byte.is_ascii_control() || byte == b' ')
        {
            return Err("invalid characters in the brain URL".into());
        }
        let url = url::Url::parse(base_url).map_err(|_| "invalid brain URL")?;
        let secure = match url.scheme() {
            "https" => true,
            "http" => false,
            _ => return Err("expected an HTTP or HTTPS brain URL".into()),
        };
        if !url.username().is_empty()
            || url.password().is_some()
            || url.query().is_some()
            || url.fragment().is_some()
        {
            return Err(
                "the brain base URL cannot contain credentials, a query or a fragment".into(),
            );
        }
        let host = match url.host().ok_or("missing brain host")? {
            url::Host::Ipv6(ip) => ip.to_string(),
            host => host.to_string(),
        };
        Ok(Self {
            secure,
            host,
            port: url.port_or_known_default().ok_or("missing brain port")?,
            prefix: url.path().trim_end_matches('/').to_owned(),
        })
    }

    fn authority(&self) -> String {
        if self.host.contains(':') {
            format!("[{}]:{}", self.host, self.port)
        } else {
            format!("{}:{}", self.host, self.port)
        }
    }

    pub fn url(&self) -> String {
        let scheme = if self.secure { "https" } else { "http" };
        format!("{scheme}://{}{}", self.authority(), self.prefix)
    }

    /// Whether the host is this computer: `localhost` or a loopback address.
    pub fn is_loopback(&self) -> bool {
        self.host == "localhost"
            || self
                .host
                .parse::<std::net::IpAddr>()
                .is_ok_and(|ip| ip.is_loopback())
    }

    pub fn is_secure(&self) -> bool {
        self.secure
    }
}

/// Whether a request failed because its connection closed before an answer came, as a kept one does
/// that the other end closed at the same moment. One that may be asked twice is asked again.
pub fn lost(error: &io::Error) -> bool {
    use io::ErrorKind::{
        BrokenPipe, ConnectionAborted, ConnectionReset, NotConnected, UnexpectedEof,
    };
    matches!(
        error.kind(),
        BrokenPipe | ConnectionAborted | ConnectionReset | NotConnected | UnexpectedEof
    )
}

/// Send one request. `path` follows the endpoint's prefix, for example `/sessions`.
pub fn send(
    endpoint: &Endpoint,
    token: Option<&str>,
    method: &str,
    path: &str,
    body: Option<&Value>,
) -> io::Result<Response> {
    send_waiting(endpoint, token, method, path, body, READ_TIMEOUT)
}

/// `send`, waiting at most `read` for each read of a plain http answer: a quick probe waits as long
/// as it waits to connect, a model's first answer minutes. https keeps its own answer timeout.
pub fn send_waiting(
    endpoint: &Endpoint,
    token: Option<&str>,
    method: &str,
    path: &str,
    body: Option<&Value>,
    read: Duration,
) -> io::Result<Response> {
    if endpoint.secure {
        return crate::tls::send(endpoint, token, method, path, body);
    }
    let stream = ask(endpoint, token, method, path, body)?;
    stream.set_read_timeout(Some(read))?;
    read_response(BufReader::new(stream))
}

/// `send_waiting` to a plain http server, ended by `stop` within the blink of an eye: the read fails
/// and the connection closes, by which a server knows that nobody waits for its answer.
pub fn send_until(
    endpoint: &Endpoint,
    method: &str,
    path: &str,
    body: Option<&Value>,
    read: Duration,
    stop: &Arc<AtomicBool>,
) -> io::Result<Response> {
    if endpoint.secure {
        let why = "only a plain http request can be stopped";
        return Err(io::Error::new(io::ErrorKind::Unsupported, why));
    }
    if stop.load(Ordering::SeqCst) {
        return Err(until::stopped());
    }
    let stream = ask(endpoint, None, method, path, body)?;
    let stream = until::Until::new(stream, Arc::clone(stop), read)?;
    read_response(BufReader::new(stream))
}

/// Open a connection to a plain http server and send it one request.
fn ask(
    endpoint: &Endpoint,
    token: Option<&str>,
    method: &str,
    path: &str,
    body: Option<&Value>,
) -> io::Result<TcpStream> {
    // localhost and multi-address services may listen on just one address family.
    let mut last_error = io::Error::new(io::ErrorKind::NotFound, "the host has no address");
    let mut stream = (endpoint.host.as_str(), endpoint.port)
        .to_socket_addrs()?
        .find_map(
            |address| match TcpStream::connect_timeout(&address, CONNECT_TIMEOUT) {
                Ok(stream) => Some(stream),
                Err(error) => {
                    last_error = error;
                    None
                }
            },
        )
        .ok_or(last_error)?;
    stream.set_write_timeout(Some(CONNECT_TIMEOUT))?;

    let payload = body.map(|b| b.to_string()).unwrap_or_default();
    let mut head = format!(
        "{method} {}{path} HTTP/1.1\r\nHost: {}\r\nUser-Agent: {USER_AGENT}\r\n\
         Accept: application/json, text/event-stream\r\nConnection: close\r\n",
        endpoint.prefix,
        endpoint.authority()
    );
    if let Some(token) = token {
        head.push_str(&format!("Authorization: Bearer {token}\r\n"));
    }
    if body.is_some() {
        head.push_str("Content-Type: application/json\r\n");
    }
    head.push_str(&format!("Content-Length: {}\r\n\r\n", payload.len()));
    stream.write_all(head.as_bytes())?;
    stream.write_all(payload.as_bytes())?;
    stream.flush()?;
    Ok(stream)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_base_urls() {
        let endpoint = Endpoint::parse("http://127.0.0.1:8787/v0/").unwrap();
        assert_eq!(endpoint.url(), "http://127.0.0.1:8787/v0");
        assert_eq!(
            Endpoint::parse("http://brain").unwrap().url(),
            "http://brain:80"
        );
        let secure = Endpoint::parse("https://endue.ai/v0").unwrap();
        assert!(secure.is_secure());
        assert_eq!(secure.url(), "https://endue.ai:443/v0");
        assert!(Endpoint::parse("ftp://x").is_err());
        assert_eq!(
            Endpoint::parse("http://[::1]/v0").unwrap().url(),
            "http://[::1]:80/v0"
        );
        assert!(Endpoint::parse("https://brain.example.test/v0?token=fixture-only").is_err());
        // A local brain's server, Ollama's among them.
        let ollama = Endpoint::parse("http://127.0.0.1:11434/").unwrap();
        assert_eq!(ollama.url(), "http://127.0.0.1:11434");
        assert!(ollama.is_loopback());
        assert_eq!(
            Endpoint::parse("http://ollama/proxy").unwrap().url(),
            "http://ollama:80/proxy"
        );
        assert!(Endpoint::parse("ollama:11434").is_err());
    }

    /// A server that answers the head and a first line, then nothing, and says when its client left.
    fn silent_server() -> (Endpoint, std::sync::mpsc::Receiver<()>) {
        let server = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let endpoint = Endpoint::parse(&format!("http://{}", server.local_addr().unwrap()));
        let (left, gone) = std::sync::mpsc::channel();
        std::thread::spawn(move || {
            let (mut client, _) = server.accept().unwrap();
            let mut asked = [0; 1024];
            let _ = io::Read::read(&mut client, &mut asked).unwrap();
            client.write_all(b"HTTP/1.1 200 OK\r\n\r\nfirst\n").unwrap();
            // The end of what the client sends is its end.
            while io::Read::read(&mut client, &mut asked).is_ok_and(|n| n > 0) {}
            let _ = left.send(());
        });
        (endpoint.unwrap(), gone)
    }

    #[test]
    fn a_request_ends_when_nobody_wants_its_answer_any_more() {
        let (endpoint, gone) = silent_server();
        let stop = Arc::new(AtomicBool::new(false));
        let long = Duration::from_secs(60);
        let answer = send_until(&endpoint, "GET", "/", None, long, &stop).unwrap();
        let mut lines = answer.lines();
        assert_eq!(lines.next().unwrap().unwrap(), "first");
        let wants = Arc::clone(&stop);
        std::thread::spawn(move || {
            std::thread::sleep(Duration::from_millis(80));
            wants.store(true, Ordering::SeqCst);
        });
        let since = std::time::Instant::now();
        assert_eq!(lines.next().unwrap().unwrap_err().to_string(), "stopped");
        assert!(since.elapsed() < Duration::from_secs(5), "it waited on");
        drop(lines);
        gone.recv_timeout(Duration::from_secs(5))
            .expect("it hung on");
        // One that was stopped before it began is never sent.
        let again = send_until(&endpoint, "GET", "/", None, long, &stop);
        assert_eq!(again.err().unwrap().to_string(), "stopped");
    }

    #[test]
    fn a_server_that_says_nothing_for_too_long_is_given_up() {
        let (endpoint, _gone) = silent_server();
        let (stop, short) = (Arc::default(), Duration::from_millis(120));
        let answer = send_until(&endpoint, "GET", "/", None, short, &stop).unwrap();
        let mut lines = answer.lines();
        assert_eq!(lines.next().unwrap().unwrap(), "first");
        let late = lines.next().unwrap().unwrap_err();
        assert_eq!(late.kind(), io::ErrorKind::TimedOut);
    }
}
