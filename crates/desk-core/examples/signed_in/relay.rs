//! endue AI's address on this computer for one run. What is asked there goes on to endue AI with the
//! signed-in person's token, renewed when it is due, and the answer comes back as it arrives; the
//! token stays in this program. Only a program on this computer that was told the address can ask, for
//! it holds 128 random bits, and only what a run needs: the model API and the decision relay, and
//! nothing else of the person's account.

use std::io::{self, BufRead, BufReader, Write};
use std::net::{TcpListener, TcpStream};
use std::sync::Arc;
use std::thread;

use desk_brain_endue::http::{Endpoint, Response, lost, send};
use desk_platform::Tokens;
use serde_json::{Value, json};

/// What may be asked, by how its path begins.
const OPEN: [&str; 2] = ["/api/v1/llm/", "/api/v1/ai/desk/decisions"];
/// The most bytes a request may hold.
const MOST: usize = 32 * 1024 * 1024;

struct Relay {
    platform: Endpoint,
    tokens: Arc<dyn Tokens>,
    secret: String,
}

/// Serve endue AI at `platform` as the person `tokens` stands for, until the program ends: the
/// address to ask instead of endue AI's.
pub fn start(platform: &str, tokens: Arc<dyn Tokens>) -> Result<String, String> {
    let mut bits = [0u8; 16];
    getrandom::fill(&mut bits).map_err(|e| format!("this computer gives no random bits: {e}"))?;
    let relay = Arc::new(Relay {
        platform: Endpoint::parse(platform)?,
        tokens,
        secret: bits.iter().map(|b| format!("{b:02x}")).collect(),
    });
    let nowhere = |e: io::Error| format!("cannot listen on this computer: {e}");
    let listener = TcpListener::bind(("127.0.0.1", 0)).map_err(nowhere)?;
    let at = listener.local_addr().map_err(nowhere)?;
    let address = format!("http://{at}/{}", relay.secret);
    thread::spawn(move || {
        for stream in listener.incoming().flatten() {
            let relay = Arc::clone(&relay);
            // One that hung up hears nothing more, and there is nobody else to tell.
            thread::spawn(move || drop(relay.answer(stream)));
        }
    });
    Ok(address)
}

impl Relay {
    /// Answer the one request `stream` brings.
    fn answer(&self, mut stream: TcpStream) -> io::Result<()> {
        let Some(asked) = Asked::read(&mut BufReader::new(&stream))? else {
            return refuse(&mut stream, 400, "not a request with a JSON body or none");
        };
        let Some(path) = self.open(&asked.target) else {
            return refuse(&mut stream, 404, "the run's address does not lead there");
        };
        match self.ask(&asked, path) {
            Ok(reply) => pass_on(reply, &mut stream),
            Err(why) => refuse(&mut stream, 502, &format!("no answer from endue AI: {why}")),
        }
    }

    /// The path at endue AI that `target` asks for, when it may be asked.
    fn open<'a>(&self, target: &'a str) -> Option<&'a str> {
        let path = target.strip_prefix('/')?.strip_prefix(&self.secret)?;
        // Nothing asked here needs an escape, and one could write a path that leads elsewhere.
        let plain = !path.contains("..") && !path.contains(['%', '\\']);
        (plain && OPEN.iter().any(|open| path.starts_with(open))).then_some(path)
    }

    /// endue AI's answer. A token it refuses is renewed once, as the desk does.
    fn ask(&self, asked: &Asked, path: &str) -> io::Result<Response> {
        let ended = || io::Error::other("the sign-in ended");
        let token = self.tokens.token().ok_or_else(ended)?;
        let reply = self.send(asked, path, &token)?;
        if reply.status != 401 {
            return Ok(reply);
        }
        match self.tokens.refresh(&token) {
            Some(fresh) => self.send(asked, path, &fresh),
            None => Ok(reply),
        }
    }

    /// One request, asked once more when its connection closed before any answer (ADR 0981).
    fn send(&self, asked: &Asked, path: &str, token: &str) -> io::Result<Response> {
        let body = asked.body.as_ref();
        let ask = || send(&self.platform, Some(token), &asked.method, path, body);
        ask().or_else(|e| if lost(&e) { ask() } else { Err(e) })
    }
}

/// A request as it reached the relay.
struct Asked {
    method: String,
    target: String,
    body: Option<Value>,
}

impl Asked {
    /// The request `from` brings; none when it does not read as one, or its body is not JSON.
    fn read(from: &mut impl BufRead) -> io::Result<Option<Self>> {
        let mut line = String::new();
        from.read_line(&mut line)?;
        let mut words = line.split_whitespace().map(str::to_owned);
        let (Some(method), Some(target)) = (words.next(), words.next()) else {
            return Ok(None);
        };
        let mut length = 0;
        loop {
            line.clear();
            if from.read_line(&mut line)? == 0 || line.trim().is_empty() {
                break;
            }
            if let Some((name, value)) = line.split_once(':')
                && name.eq_ignore_ascii_case("content-length")
            {
                length = value.trim().parse().unwrap_or(usize::MAX);
            }
        }
        if length > MOST {
            return Ok(None);
        }
        let mut bytes = vec![0; length];
        from.read_exact(&mut bytes)?;
        let body = match length {
            0 => None,
            _ => match serde_json::from_slice(&bytes) {
                Ok(body) => Some(body),
                Err(_) => return Ok(None),
            },
        };
        Ok(Some(Self {
            method,
            target,
            body,
        }))
    }
}

/// Hand `reply` on piece by piece as it arrives. One that stops before its end is left without its
/// last piece, so whoever asked sees that it was cut short.
fn pass_on(reply: Response, to: &mut TcpStream) -> io::Result<()> {
    let kind = match reply.is_event_stream() {
        true => "text/event-stream",
        false => "application/json",
    };
    let status = reply.status;
    let head = format!(
        "HTTP/1.1 {status} endue AI\r\nContent-Type: {kind}\r\nTransfer-Encoding: chunked\r\n\
         Connection: close\r\n\r\n"
    );
    to.write_all(head.as_bytes())?;
    let mut body = reply.into_body();
    loop {
        let piece = body.fill_buf()?;
        let size = piece.len();
        let sized = [format!("{size:x}\r\n").as_bytes(), piece, b"\r\n"].concat();
        to.write_all(&sized)?;
        body.consume(size);
        // The piece of no bytes is the last one.
        if size == 0 {
            return Ok(());
        }
    }
}

/// Say why there is no answer, in endue AI's own form of an error.
fn refuse(to: &mut TcpStream, status: u16, why: &str) -> io::Result<()> {
    let body = json!({ "error": { "code": "signed_in", "message": why } }).to_string();
    let head = format!(
        "HTTP/1.1 {status} signed_in\r\nContent-Type: application/json\r\nContent-Length: {}\r\n\
         Connection: close\r\n\r\n",
        body.len()
    );
    to.write_all(head.as_bytes())?;
    to.write_all(body.as_bytes())
}
