//! The Telegram Bot API (https://core.telegram.org/bots/api) as this crate uses it: JSON calls, and
//! a multipart body for a picture or a video. The bot's token is in each URL, so nothing of a failed
//! call's own message is ever kept, logged or shown: a call fails with a [`Fault`] alone.

use std::fs;
use std::path::Path;
use std::time::{Duration, SystemTime};

use desk_phone::seal::random_text;
use desk_sys::net::{Method, Request, Response, exact_host, fetch_at_most};
use serde_json::{Map, Value, json};

/// Where the Bot API answers.
pub const TELEGRAM: &str = "https://api.telegram.org";
/// The largest answer read: a hundred messages of 4,096 characters and what is told of each.
const MOST: u64 = 8 * 1024 * 1024;
/// How long a call waits. A read waits `hold` more.
const PATIENCE: Duration = Duration::from_secs(15);
/// How long an upload waits.
const UPLOAD: Duration = Duration::from_secs(120);
/// The longest wait the messenger asks for that a send waits out before it tries once more.
const SHORT_WAIT: u64 = 5;

/// Why a call did not work.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Fault {
    /// The messenger does not know the token (401, or 404 for one of another shape).
    Token,
    /// Another program reads the same bot (409).
    Taken,
    /// Not reached, or too many calls: wait this many seconds, when it said how long.
    Offline(Option<u64>),
    /// The messenger refused the call itself: a message gone, a chat that blocked the bot.
    Refused,
}

/// A bot of the messenger by its token.
#[derive(Clone)]
pub struct Api {
    base: String,
    token: String,
}

/// An answer and when the messenger gave it, by its own clock.
pub struct Answered {
    pub result: Value,
    pub at: SystemTime,
}

/// A file sent with a message: its field, its name, its type and its bytes.
struct Part<'a> {
    field: &'a str,
    name: &'a str,
    kind: &'a str,
    bytes: Vec<u8>,
}

impl Api {
    pub fn new(base: &str, token: &str) -> Self {
        Self {
            base: base.trim_end_matches('/').to_owned(),
            token: token.to_owned(),
        }
    }

    /// Call `method` with `params`; waits out one short pause the messenger asks for.
    pub fn call(&self, method: &str, params: Value) -> Result<Value, Fault> {
        let body = serde_json::to_vec(&params).map_err(|_| Fault::Refused)?;
        self.patient(method, "application/json", &body, PATIENCE)
    }

    /// The updates from number `next` on, waiting up to `hold` for the first one.
    pub fn updates(&self, next: i64, hold: Duration) -> Result<Answered, Fault> {
        let params = json!({
            "offset": next,
            "timeout": hold.as_secs(),
            "allowed_updates": ["message", "callback_query"],
        });
        let body = serde_json::to_vec(&params).map_err(|_| Fault::Refused)?;
        self.once("getUpdates", "application/json", &body, hold + PATIENCE)
    }

    /// Send a PNG picture as `fields` say.
    pub fn picture(&self, png: &[u8], fields: Map<String, Value>) -> Result<Value, Fault> {
        let part = Part {
            field: "photo",
            name: "eris.png",
            kind: "image/png",
            bytes: png.to_vec(),
        };
        self.upload("sendPhoto", part, fields)
    }

    /// Send the MP4 at `path` as `fields` say.
    pub fn video(&self, path: &Path, fields: Map<String, Value>) -> Result<Value, Fault> {
        let part = Part {
            field: "video",
            name: "eris.mp4",
            kind: "video/mp4",
            bytes: fs::read(path).map_err(|_| Fault::Refused)?,
        };
        self.upload("sendVideo", part, fields)
    }

    fn upload(
        &self,
        method: &str,
        part: Part<'_>,
        fields: Map<String, Value>,
    ) -> Result<Value, Fault> {
        let boundary = format!("eris-{}", random_text(18));
        let body = multipart(&boundary, &part, &fields);
        let kind = format!("multipart/form-data; boundary={boundary}");
        self.patient(method, &kind, &body, UPLOAD)
    }

    fn patient(
        &self,
        method: &str,
        kind: &str,
        body: &[u8],
        wait: Duration,
    ) -> Result<Value, Fault> {
        match self.once(method, kind, body, wait) {
            Err(Fault::Offline(Some(seconds))) if seconds <= SHORT_WAIT => {
                std::thread::sleep(Duration::from_secs(seconds));
                self.once(method, kind, body, wait)
            }
            other => other,
        }
        .map(|answered| answered.result)
    }

    fn once(
        &self,
        method: &str,
        kind: &str,
        body: &[u8],
        wait: Duration,
    ) -> Result<Answered, Fault> {
        let request = Request {
            url: format!("{}/bot{}/{method}", self.base, self.token),
            method: Method::Post,
            headers: [("content-type".to_owned(), kind.to_owned())].into(),
            body: Some(body.to_vec()),
            timeout: Some(wait),
            allowed_hosts: exact_host(&self.base).into_iter().collect(),
        };
        let response = fetch_at_most(&request, MOST).map_err(|_| Fault::Offline(None))?;
        answered(&response)
    }
}

/// What `response` says: its result, or why there is none.
fn answered(response: &Response) -> Result<Answered, Fault> {
    let body: Value = serde_json::from_slice(&response.body).unwrap_or(Value::Null);
    if response.status == 200 && body["ok"] == json!(true) {
        return Ok(Answered {
            result: body["result"].clone(),
            at: told_at(response).unwrap_or_else(SystemTime::now),
        });
    }
    Err(match response.status {
        401 | 404 => Fault::Token,
        409 => Fault::Taken,
        429 => Fault::Offline(body["parameters"]["retry_after"].as_u64()),
        400..=499 => Fault::Refused,
        _ => Fault::Offline(None),
    })
}

/// The time the messenger's own clock said, so a computer with a wrong clock calls nothing late.
fn told_at(response: &Response) -> Option<SystemTime> {
    let date = response.headers.get("date")?;
    let zoned = jiff::fmt::rfc2822::parse(date).ok()?;
    let seconds = u64::try_from(zoned.timestamp().as_second()).ok()?;
    Some(SystemTime::UNIX_EPOCH + Duration::from_secs(seconds))
}

/// `part` and `fields` as a multipart/form-data body; a field that is no text goes as its JSON.
fn multipart(boundary: &str, part: &Part<'_>, fields: &Map<String, Value>) -> Vec<u8> {
    let mut out = Vec::with_capacity(part.bytes.len() + 1024);
    for (name, value) in fields {
        let text = value
            .as_str()
            .map_or_else(|| value.to_string(), str::to_owned);
        let head = format!(
            "--{boundary}\r\nContent-Disposition: form-data; name=\"{name}\"\r\n\r\n{text}\r\n"
        );
        out.extend_from_slice(head.as_bytes());
    }
    let head = format!(
        "--{boundary}\r\nContent-Disposition: form-data; name=\"{}\"; filename=\"{}\"\r\n\
         Content-Type: {}\r\n\r\n",
        part.field, part.name, part.kind
    );
    out.extend_from_slice(head.as_bytes());
    out.extend_from_slice(&part.bytes);
    out.extend_from_slice(format!("\r\n--{boundary}--\r\n").as_bytes());
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    fn response(status: u16, body: &str) -> Response {
        Response {
            status,
            headers: [(
                "date".to_owned(),
                "Thu, 24 Dec 2026 05:24:31 GMT".to_owned(),
            )]
            .into(),
            body: body.as_bytes().to_vec(),
        }
    }

    #[test]
    fn each_refusal_is_told_apart() {
        let fault = |status, body| answered(&response(status, body)).err();
        assert_eq!(fault(401, "{\"ok\":false}"), Some(Fault::Token));
        assert_eq!(fault(404, "{\"ok\":false}"), Some(Fault::Token));
        assert_eq!(fault(409, "{\"ok\":false}"), Some(Fault::Taken));
        assert_eq!(fault(400, "{\"ok\":false}"), Some(Fault::Refused));
        assert_eq!(fault(403, "{\"ok\":false}"), Some(Fault::Refused));
        assert_eq!(fault(502, "<html>"), Some(Fault::Offline(None)));
        assert_eq!(fault(200, "<html>"), Some(Fault::Offline(None)));
        let busy = "{\"ok\":false,\"parameters\":{\"retry_after\":7}}";
        assert_eq!(fault(429, busy), Some(Fault::Offline(Some(7))));
    }

    #[test]
    fn an_answer_tells_the_messengers_own_time() {
        let told = answered(&response(200, "{\"ok\":true,\"result\":[1]}")).ok();
        let at = told.map(|a| (a.result, desk_phone::pairing::rfc3339(a.at)));
        assert_eq!(at, Some((json!([1]), "2026-12-24T05:24:31Z".to_owned())));
    }

    #[test]
    fn a_picture_goes_as_a_form_with_its_fields() {
        let part = Part {
            field: "photo",
            name: "eris.png",
            kind: "image/png",
            bytes: vec![1, 2, 3],
        };
        let mut fields = Map::new();
        fields.insert("chat_id".to_owned(), json!(7));
        fields.insert("caption".to_owned(), json!("보낼까요?"));
        let body = multipart("b", &part, &fields);
        let text = String::from_utf8_lossy(&body);
        assert!(text.contains("name=\"chat_id\"\r\n\r\n7\r\n"), "{text}");
        assert!(text.contains("name=\"caption\"\r\n\r\n보낼까요?\r\n"));
        assert!(text.contains("filename=\"eris.png\"\r\nContent-Type: image/png\r\n\r\n"));
        assert!(body.ends_with(b"\x01\x02\x03\r\n--b--\r\n"));
    }
}
