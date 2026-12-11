//! Model catalog and thread archive requests to the local Codex App Server.

use desk_bridge::{CodexEffort, CodexModel};
use desk_sys::{Error, ErrorCode, proc};
use serde_json::{Value, json};
use std::{
    collections::BTreeMap,
    path::Path,
    sync::mpsc,
    time::{Duration, Instant},
};

const LIMIT: usize = 1024 * 1024;

pub(crate) fn list(
    program: &Path,
    cwd: &Path,
    path: Option<String>,
) -> Result<Vec<CodexModel>, Error> {
    let server = Server::start(program, cwd, path)?;
    let mut cursor = Value::Null;
    let mut all = Vec::new();
    for id in 2..=5 {
        let page = server.request(
            id,
            "model/list",
            json!({
                "limit": 100, "includeHidden": false, "cursor": cursor,
            }),
        )?;
        all.extend(
            page["data"]
                .as_array()
                .into_iter()
                .flatten()
                .filter_map(model),
        );
        cursor = page["nextCursor"].clone();
        if !cursor.is_string() {
            break;
        }
    }
    Ok(all)
}

pub(crate) fn archive(
    program: &Path,
    cwd: &Path,
    path: Option<String>,
    session: &str,
    archived: bool,
) -> Result<(), Error> {
    let server = Server::start(program, cwd, path)?;
    let method = if archived {
        "thread/archive"
    } else {
        "thread/unarchive"
    };
    server.request(2, method, json!({ "threadId": session }))?;
    Ok(())
}

struct Server {
    child: proc::Process,
    recv: mpsc::Receiver<Value>,
    until: Instant,
}

impl Server {
    fn start(program: &Path, cwd: &Path, path: Option<String>) -> Result<Self, Error> {
        let mut env = BTreeMap::new();
        if let Some(path) = path {
            env.insert("PATH".to_owned(), path);
        }
        let (send, recv) = mpsc::sync_channel(6);
        let mut pending = Vec::new();
        let child = proc::spawn(
            &proc::SpawnOptions {
                program: program.display().to_string(),
                args: vec!["app-server".into(), "--listen".into(), "stdio://".into()],
                cwd: Some(cwd.to_path_buf()),
                env,
                ..proc::SpawnOptions::default()
            },
            move |event| {
                if let proc::Event::Output {
                    stream: proc::Stream::Stdout,
                    data,
                } = event
                {
                    pending.extend(&data);
                    while let Some(at) = pending.iter().position(|b| *b == b'\n') {
                        let line: Vec<u8> = pending.drain(..=at).collect();
                        if let Ok(message) = serde_json::from_slice::<Value>(&line)
                            && message["id"].as_u64().is_some()
                            && (message.get("result").is_some() || message.get("error").is_some())
                        {
                            let _ = send.try_send(message);
                        }
                    }
                    if pending.len() > LIMIT {
                        pending.clear();
                    }
                }
            },
        )?;
        let until = Instant::now() + Duration::from_secs(12);
        let server = Self { child, recv, until };
        server.request(
            1,
            "initialize",
            json!({
                "clientInfo": { "name": "endue_desk", "title": "endue Desk", "version": "0.0.0" }
            }),
        )?;
        server.write(json!({"method": "initialized"}))?;
        Ok(server)
    }

    fn write(&self, message: Value) -> Result<(), Error> {
        self.child.write(format!("{message}\n").as_bytes())
    }

    fn request(&self, id: u64, method: &str, params: Value) -> Result<Value, Error> {
        self.write(json!({"id": id, "method": method, "params": params}))?;
        loop {
            let response = self
                .recv
                .recv_timeout(self.until.saturating_duration_since(Instant::now()))
                .map_err(|why| match why {
                    mpsc::RecvTimeoutError::Timeout => {
                        Error::new(ErrorCode::Timeout, "Codex did not answer")
                    }
                    mpsc::RecvTimeoutError::Disconnected => {
                        Error::new(ErrorCode::Unsupported, "Codex's App Server closed")
                    }
                })?;
            if response["id"] != id {
                continue;
            }
            if let Some(message) = response["error"]["message"].as_str() {
                return Err(Error::new(
                    ErrorCode::Unsupported,
                    super::clip(message, 240).0,
                ));
            }
            return Ok(response["result"].clone());
        }
    }
}

fn effort(value: &Value) -> Option<CodexEffort> {
    serde_json::from_value(value.clone()).ok()
}

fn model(value: &Value) -> Option<CodexModel> {
    let id = value["model"].as_str().or_else(|| value["id"].as_str())?;
    if !super::is_value(id) || value["hidden"] == true {
        return None;
    }
    Some(CodexModel {
        id: id.to_owned(),
        label: super::clip(
            value["displayName"]
                .as_str()
                .filter(|s| !s.is_empty())
                .unwrap_or(id),
            128,
        )
        .0,
        efforts: value["supportedReasoningEfforts"]
            .as_array()
            .into_iter()
            .flatten()
            .filter_map(|choice| effort(&choice["reasoningEffort"]))
            .collect(),
        default_effort: effort(&value["defaultReasoningEffort"]),
        is_default: value["isDefault"] == true,
        images: value["inputModalities"]
            .as_array()
            .is_none_or(|inputs| inputs.iter().any(|input| input == "image")),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_visible_models_and_known_efforts_are_listed() {
        let model = model(&json!({
            "model": "example-model", "displayName": "Example", "isDefault": true,
            "defaultReasoningEffort": "medium",
            "supportedReasoningEfforts": [{"reasoningEffort": "medium"}, {"reasoningEffort": "future"}],
            "inputModalities": ["text"],
        })).unwrap();
        assert_eq!(model.efforts, [CodexEffort::Medium]);
        assert!(!model.images);
        assert!(model.is_default);
    }
}
