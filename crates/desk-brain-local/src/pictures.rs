//! Pictures in the local brain's conversation (ADR 0466). A part's picture goes to the model in the
//! Ollama message's `images` (base64) for the one request that answers it; the conversation keeps
//! only the words and "(picture)" (`claude_prompt::kept` drops `images`), so the state file never
//! holds the bytes. An agent program reads the picture from a file in the brain's folder instead
//! (`Files`), removed when its run ends.

use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};

use desk_brain::{ContentPart, ImageMediaType, decode};
use serde_json::{Value, json};

use crate::{desk_words, ollama};

/// The runs that wrote pictures, so each names its files apart.
static RUNS: AtomicU64 = AtomicU64::new(0);

/// Where a picture stood in the words, in the conversation the brain keeps.
pub const PICTURE: &str = "(picture)";
/// Said in place of a picture to a model that does not take pictures.
pub const LEFT_OUT: &str = "(A picture was left out: this model does not take pictures.)";

/// The words of `parts` joined, a picture's place marked, and the pictures' base64 when the model
/// takes them (`images`).
fn split(parts: &[ContentPart], images: bool) -> (String, Vec<String>) {
    let mut text = String::new();
    let mut pictures = Vec::new();
    for part in parts {
        match part {
            ContentPart::Text(part) => text.push_str(&part.text),
            ContentPart::Image(part) if images && part.fits() => {
                if !text.is_empty() {
                    text.push('\n');
                }
                text.push_str(PICTURE);
                pictures.push(part.data.clone());
            }
            ContentPart::Image(_) => {
                if !text.is_empty() {
                    text.push('\n');
                }
                text.push_str(LEFT_OUT);
            }
        }
    }
    (text, pictures)
}

/// The person's message: its words, the desk's before them marked (`desk_words`), and its pictures
/// in `images` when the model takes them.
pub fn user(parts: &[ContentPart], images: bool) -> Value {
    let (text, pictures) = split(parts, images);
    with_images(desk_words::marked(ollama::user(&text), parts), pictures)
}

/// A tool's result and the parts sent beside it (`ToolResultRequest.content`).
pub fn tool(
    name: &str,
    output: &Value,
    failed: bool,
    parts: Option<&[ContentPart]>,
    images: bool,
) -> Value {
    let mut message = ollama::tool(name, output, failed);
    let Some(parts) = parts.filter(|p| !p.is_empty()) else {
        return message;
    };
    let (text, pictures) = split(parts, images);
    let content = message["content"].as_str().unwrap_or_default().to_owned();
    message["content"] = format!("{content}\n{text}").into();
    with_images(message, pictures)
}

fn with_images(mut message: Value, pictures: Vec<String>) -> Value {
    if !pictures.is_empty() {
        message["images"] = json!(pictures);
    }
    message
}

/// The pictures of a run, written as files in the brain's folder for an agent program to read,
/// and removed when this is dropped: when the run ends, however it ends.
#[derive(Default)]
pub struct Files {
    pub paths: Vec<PathBuf>,
}

impl Files {
    /// Write every picture of `messages` into `folder` and name each in its message's words, so
    /// the transcript tells the program which file to read. The messages lose their `images`.
    pub fn write(folder: &Path, messages: &[Value]) -> Result<(Self, Vec<Value>), String> {
        // Each run's own names: runs side by side in one folder never share a file (ADR 0794).
        let run = RUNS.fetch_add(1, Ordering::Relaxed) + 1;
        let mut files = Self::default();
        let mut out = Vec::with_capacity(messages.len());
        for message in messages {
            let mut message = message.clone();
            let pictures = match message.as_object_mut().and_then(|m| m.remove("images")) {
                Some(Value::Array(pictures)) => pictures,
                _ => {
                    out.push(message);
                    continue;
                }
            };
            let mut named = Vec::new();
            for picture in pictures.iter().filter_map(Value::as_str) {
                let Some(bytes) = decode(picture) else {
                    continue;
                };
                let kind = ImageMediaType::sniff(&bytes).unwrap_or(ImageMediaType::ImagePng);
                let name = format!(
                    "picture-{run}-{}.{}",
                    files.paths.len() + 1,
                    kind.extension()
                );
                let path = folder.join(&name);
                fs::write(&path, &bytes).map_err(|e| format!("{name} cannot be written: {e}"))?;
                files.paths.push(path);
                named.push(name);
            }
            if !named.is_empty() {
                let content = message["content"].as_str().unwrap_or_default().to_owned();
                let read = format!(
                    "{content}\n(The picture is the file {} in your folder: read it to see it.)",
                    named.join(", ")
                );
                message["content"] = read.into();
            }
            out.push(message);
        }
        Ok((files, out))
    }
}

impl Drop for Files {
    fn drop(&mut self) {
        for path in &self.paths {
            let _ = fs::remove_file(path);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use desk_brain::ImagePart;

    const PNG: &str = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";

    fn parts() -> Vec<ContentPart> {
        vec![
            ContentPart::text("what is this?"),
            ContentPart::Image(ImagePart::new(ImageMediaType::ImagePng, PNG)),
        ]
    }

    #[test]
    fn a_model_without_pictures_gets_the_words_and_one_line() {
        let message = user(&parts(), false);
        assert_eq!(message["content"], format!("what is this?\n{LEFT_OUT}"));
        assert!(message.get("images").is_none());
        let message = user(&parts(), true);
        assert_eq!(message["images"][0], PNG);
    }

    #[test]
    fn a_picture_file_goes_when_the_run_ends() {
        let folder = std::env::temp_dir().join(format!("pictures-{}", std::process::id()));
        fs::create_dir_all(&folder).unwrap();
        let (files, messages) = Files::write(&folder, &[user(&parts(), true)]).unwrap();
        let path = files.paths[0].clone();
        let name = path.file_name().unwrap().to_string_lossy().into_owned();
        assert!(name.starts_with("picture-") && name.ends_with("-1.png"));
        assert!(path.is_file());
        assert!(messages[0].get("images").is_none());
        assert!(messages[0]["content"].as_str().unwrap().contains(&name));
        // Another run in the same folder names its picture apart.
        let (again, _) = Files::write(&folder, &[user(&parts(), true)]).unwrap();
        assert_ne!(again.paths[0], path);
        drop(files);
        assert!(!path.exists());
        let _ = fs::remove_dir_all(&folder);
    }
}
