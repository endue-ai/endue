//! A fake OpenAI-compatible server on std's TcpListener for the openai tests, endue AI's model and
//! desk-core's signed-in run: `…/models` answers a list, every other request takes the next scripted
//! reply and is recorded with its headers.
#![allow(dead_code)]

use std::collections::VecDeque;
use std::io::{BufRead, BufReader, Read, Write};
use std::net::{TcpListener, TcpStream};
use std::sync::{Arc, Mutex};
use std::thread;

use serde_json::{Value, json};

/// What the fake answers to one chat request.
pub enum Answer {
    /// 200, `text/event-stream`, these `data:` payloads (each one event), then `[DONE]`.
    Events(Vec<Value>),
    /// The same without `[DONE]`, and the connection closes before the body ends.
    Cut(Vec<Value>),
    /// 200 with one JSON completion.
    Whole(Value),
    /// This status with this body.
    Error(u16, String),
    /// Nothing: the connection closes once the request was read.
    Gone,
}

/// One request the fake took: method, path, its `Authorization` header and its JSON body.
#[derive(Debug, Clone)]
pub struct Seen {
    pub method: String,
    pub path: String,
    pub authorization: Option<String>,
    pub body: Value,
}

pub struct FakeOpenAi {
    pub url: String,
    seen: Arc<Mutex<Vec<Seen>>>,
}

impl FakeOpenAi {
    /// A server under `/v1` that lists `models` (each `{ "id": … }` plus `extra`) and answers chat
    /// requests in order with `answers`.
    pub fn start(models: Value, answers: Vec<Answer>) -> Self {
        Self::serve(Ok(models), answers)
    }

    /// A server whose `/models` answers `status` with `body`.
    pub fn listing_fails(status: u16, body: &str, answers: Vec<Answer>) -> Self {
        Self::serve(Err((status, body.to_owned())), answers)
    }

    fn serve(models: Result<Value, (u16, String)>, answers: Vec<Answer>) -> Self {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let url = format!("http://{}/v1", listener.local_addr().unwrap());
        let seen = Arc::new(Mutex::new(Vec::new()));
        let kept = Arc::clone(&seen);
        let mut answers: VecDeque<Answer> = answers.into();
        thread::spawn(move || {
            for stream in listener.incoming() {
                let Ok(stream) = stream else { return };
                let request = read(&stream);
                let listing = request.path.ends_with("/models");
                kept.lock().unwrap().push(request);
                if listing {
                    match &models {
                        Ok(models) => reply(stream, Answer::Whole(models.clone())),
                        Err((status, body)) => reply(stream, Answer::Error(*status, body.clone())),
                    }
                    continue;
                }
                match answers.pop_front() {
                    Some(answer) => reply(stream, answer),
                    None => reply(stream, Answer::Error(500, "no answer left".to_owned())),
                }
            }
        });
        Self { url, seen }
    }

    /// Every request so far, `/models` included.
    pub fn seen(&self) -> Vec<Seen> {
        self.seen.lock().unwrap().clone()
    }

    /// The chat requests so far.
    pub fn chats(&self) -> Vec<Seen> {
        self.seen()
            .into_iter()
            .filter(|s| s.path.ends_with("/chat/completions"))
            .collect()
    }
}

/// `{ "data": [ { "id": model, …extra } ] }`, as `/models` answers.
pub fn listed(model: &str, extra: Value) -> Value {
    let mut entry = json!({ "id": model, "object": "model" });
    if let (Some(entry), Some(extra)) = (entry.as_object_mut(), extra.as_object()) {
        entry.extend(extra.clone());
    }
    json!({ "object": "list", "data": [entry] })
}

/// A delta of answer text.
pub fn text(text: &str) -> Value {
    json!({ "choices": [{ "index": 0, "delta": { "content": text }, "finish_reason": null }] })
}

/// A delta of tool call `index`: its id and name when given, a piece of its arguments.
pub fn call(index: u64, id: Option<&str>, name: Option<&str>, arguments: &str) -> Value {
    let mut function = json!({ "arguments": arguments });
    if let Some(name) = name {
        function["name"] = json!(name);
    }
    let mut call = json!({ "index": index, "type": "function", "function": function });
    if let Some(id) = id {
        call["id"] = json!(id);
    }
    json!({ "choices": [{ "index": 0, "delta": { "tool_calls": [call] }, "finish_reason": null }] })
}

/// The last delta, with its finish reason.
pub fn finish(reason: &str) -> Value {
    json!({ "choices": [{ "index": 0, "delta": {}, "finish_reason": reason }] })
}

fn read(stream: &TcpStream) -> Seen {
    let mut reader = BufReader::new(stream);
    let mut line = String::new();
    reader.read_line(&mut line).unwrap();
    let mut words = line.split_whitespace();
    let method = words.next().unwrap_or_default().to_owned();
    let path = words.next().unwrap_or_default().to_owned();
    let (mut length, mut authorization) = (0, None);
    loop {
        line.clear();
        if reader.read_line(&mut line).unwrap() == 0 || line.trim().is_empty() {
            break;
        }
        if let Some((name, value)) = line.split_once(':') {
            if name.eq_ignore_ascii_case("content-length") {
                length = value.trim().parse().unwrap();
            } else if name.eq_ignore_ascii_case("authorization") {
                authorization = Some(value.trim().to_owned());
            }
        }
    }
    let mut body = vec![0; length];
    reader.read_exact(&mut body).unwrap();
    Seen {
        method,
        path,
        authorization,
        body: serde_json::from_slice(&body).unwrap_or(Value::Null),
    }
}

fn reply(mut stream: TcpStream, answer: Answer) {
    let (events, done) = match answer {
        Answer::Whole(body) => return sized(stream, 200, &body.to_string()),
        Answer::Error(status, body) => return sized(stream, status, &body),
        Answer::Gone => return,
        Answer::Events(events) => (events, true),
        Answer::Cut(events) => (events, false),
    };
    let head = "HTTP/1.1 200 OK\r\nContent-Type: text/event-stream\r\n\
                Transfer-Encoding: chunked\r\nConnection: close\r\n\r\n";
    let _ = stream.write_all(head.as_bytes());
    let mut chunk = |data: String| {
        let _ = stream.write_all(format!("{:x}\r\n{data}\r\n", data.len()).as_bytes());
        let _ = stream.flush();
    };
    for event in events {
        chunk(format!("data: {event}\n\n"));
    }
    if done {
        chunk("data: [DONE]\n\n".to_owned());
        let _ = stream.write_all(b"0\r\n\r\n");
    }
}

fn sized(mut stream: TcpStream, status: u16, body: &str) {
    let head = format!(
        "HTTP/1.1 {status} Answer\r\nContent-Type: application/json\r\n\
         Content-Length: {}\r\nConnection: close\r\n\r\n",
        body.len()
    );
    let _ = stream.write_all(format!("{head}{body}").as_bytes());
}
