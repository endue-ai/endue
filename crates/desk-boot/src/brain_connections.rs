//! The connections the person adds as Eris's brains (ADR 0712): each one a `LocalBrain` on
//! desk-brain-local's `OpenAiCompatible`, its sessions in `<data>/connection-brains/<id>`, its key
//! read from the OS keychain (`brain/<key>`) for each request and never kept here. Check asks the
//! server as the settings' Check does; Found looks for OpenAI-compatible servers on this computer
//! at their usual ports.

use std::path::PathBuf;
use std::sync::Arc;

use desk_brain::Brain;
use desk_brain_local::{LocalBrain, OpenAiCompatible, OpenAiOptions};
use desk_bridge::{BrainConnection, BrainConnectionsCheckResult, BrainFoundServer};
use desk_core::BrainConnections;
use desk_core::account::Keychain;

/// The servers Found looks for: what each is, and its OpenAI-compatible address.
const USUAL: [(&str, &str); 3] = [
    ("Ollama", "http://127.0.0.1:11434/v1"),
    ("LM Studio", "http://127.0.0.1:1234/v1"),
    ("llama.cpp", "http://127.0.0.1:8080/v1"),
];

/// Connections made into brains, with their sessions under `folder`.
pub struct OpenAiConnections {
    folder: PathBuf,
    keychain: Option<Arc<dyn Keychain>>,
}

impl OpenAiConnections {
    pub fn new(folder: PathBuf, keychain: Option<Arc<dyn Keychain>>) -> Self {
        Self { folder, keychain }
    }

    /// What the model of `connection` is asked with: its address, model, window, pictures and,
    /// when it has one, where its key comes from.
    pub fn options(&self, connection: &BrainConnection, key: Option<&str>) -> OpenAiOptions {
        let mut options = OpenAiOptions::new(&connection.url, &connection.model)
            .with_images(connection.images == Some(true));
        if let Some(tokens) = connection.window {
            options = options.with_window(tokens);
        }
        if let (Some(name), Some(keychain)) = (key, self.keychain.clone()) {
            let account = format!("brain/{name}");
            options = options.with_key(move || keychain.get(&account).ok().flatten());
        }
        options
    }
}

impl BrainConnections for OpenAiConnections {
    fn make(
        &self,
        connection: &BrainConnection,
        key: Option<&str>,
    ) -> Result<Arc<dyn Brain>, String> {
        let model = OpenAiCompatible::new(self.options(connection, key))?;
        let folder = self.folder.join(&connection.id);
        let brain = LocalBrain::with_model(folder, &connection.model, Box::new(model))?;
        Ok(Arc::new(brain))
    }

    fn check(
        &self,
        connection: &BrainConnection,
        key: Option<&str>,
    ) -> BrainConnectionsCheckResult {
        let checked = match OpenAiCompatible::new(self.options(connection, key)) {
            Ok(model) => model.check(),
            Err(why) => desk_brain_local::Checked {
                error: Some(why),
                ..Default::default()
            },
        };
        BrainConnectionsCheckResult {
            ok: checked.ok,
            ms: checked.ms,
            models: checked.models,
            listed: checked.listed,
            tools: checked.tools,
            window: checked.window,
            error: checked.error.map(|why| why.chars().take(500).collect()),
        }
    }

    fn found(&self) -> Vec<BrainFoundServer> {
        USUAL
            .iter()
            .filter_map(|(name, url)| {
                let probe = OpenAiCompatible::new(OpenAiOptions::new(url, "any")).ok()?;
                let models = probe.models().ok()?;
                Some(BrainFoundServer {
                    name: (*name).to_owned(),
                    url: (*url).to_owned(),
                    models: models.into_iter().take(500).collect(),
                })
            })
            .collect()
    }
}

#[cfg(test)]
mod tests {
    use std::io::{BufRead, BufReader, Write};
    use std::net::TcpListener;
    use std::sync::{Arc, Mutex};
    use std::thread;

    use desk_bridge::{BrainConnection, BrainConnectionKind};
    use desk_core::BrainConnections;
    use desk_core::account::Keychain;
    use desk_sys::keychain::fake::FakeKeychain;

    use super::OpenAiConnections;

    /// A server that lists one model and keeps each request's Authorization header.
    fn listing() -> (String, Arc<Mutex<Vec<String>>>) {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let url = format!("http://{}/v1", listener.local_addr().unwrap());
        let seen = Arc::new(Mutex::new(Vec::new()));
        let kept = Arc::clone(&seen);
        thread::spawn(move || {
            for stream in listener.incoming().flatten() {
                let mut reader = BufReader::new(&stream);
                let mut line = String::new();
                while reader.read_line(&mut line).is_ok_and(|n| n > 2) {
                    if let Some(value) = line.strip_prefix("Authorization: ") {
                        kept.lock().unwrap().push(value.trim().to_owned());
                    }
                    line.clear();
                }
                let body = r#"{"data":[{"id":"m"}]}"#;
                let head = format!(
                    "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\n\r\n",
                    body.len()
                );
                let _ = (&stream).write_all(format!("{head}{body}").as_bytes());
            }
        });
        (url, seen)
    }

    #[test]
    fn a_connection_is_made_with_its_key_from_the_keychain() {
        let (url, seen) = listing();
        let keychain = Arc::new(FakeKeychain::new());
        keychain.set("brain/router", "example-key").unwrap();
        let folder =
            std::env::temp_dir().join(format!("desk-boot-connections-{}", std::process::id()));
        let connections = OpenAiConnections::new(folder.clone(), Some(keychain.clone()));
        let connection = BrainConnection {
            id: "router".to_owned(),
            kind: BrainConnectionKind::OpenaiCompatible,
            name: "OpenRouter".to_owned(),
            url,
            model: "m".to_owned(),
            window: Some(32768),
            images: None,
        };
        let options = connections.options(&connection, Some("router"));
        assert_eq!(options.window, Some(32768));
        assert!(!format!("{options:?}").contains("example-key"));
        let first = desk_brain_local::OpenAiCompatible::new(options).unwrap();
        assert_eq!(first.models().unwrap(), ["m"]);
        // The key is read for each request: a key changed in the keychain is the one sent next.
        keychain.set("brain/router", "changed-key").unwrap();
        let options = connections.options(&connection, Some("router"));
        let second = desk_brain_local::OpenAiCompatible::new(options).unwrap();
        second.models().unwrap();
        assert_eq!(
            *seen.lock().unwrap(),
            ["Bearer example-key", "Bearer changed-key"]
        );
        assert!(connections.make(&connection, Some("router")).is_ok());
        let _ = std::fs::remove_dir_all(folder);
    }
}
