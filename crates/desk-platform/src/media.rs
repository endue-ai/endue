//! A file the person hands an endue AI agent with a line (ADR 0740): uploaded to their media as
//! endue.ai's raw upload (`POST /api/v1/media`, the file's bytes with its media type and
//! `x-filename`, for the agent and, in a topic, the topic); its id goes with the line.

use std::time::Duration;

use desk_sys::net::{MAX_BODY_BYTES, Method};
use serde::Deserialize;

use crate::http::{encode, unwrap};
use crate::run::valid_id;
use crate::{ErrorKind, Platform, PlatformError, Result};

/// The most bytes one file may have: endue AI's limit.
pub const MAX_MEDIA: usize = 50 * 1024 * 1024;
/// The most files one line carries.
pub const MAX_ATTACHMENTS: usize = 20;
/// How long one upload may take.
pub const UPLOAD_TIMEOUT: Duration = Duration::from_secs(120);

#[derive(Debug, Deserialize)]
struct Uploaded {
    id: String,
}

impl Platform {
    /// Upload one file for `agent_id` (in `topic_id` when given); the media's id.
    pub fn upload_media(
        &self,
        agent_id: &str,
        topic_id: Option<&str>,
        name: &str,
        media_type: &str,
        bytes: Vec<u8>,
    ) -> Result<String> {
        if bytes.is_empty() || bytes.len() > MAX_MEDIA {
            return Err(PlatformError::new(
                ErrorKind::Invalid,
                format!("A file must have 1 to {MAX_MEDIA} bytes"),
            ));
        }
        let mut request = self.request(
            Method::Post,
            "/api/v1/media",
            None,
            UPLOAD_TIMEOUT,
            "application/json",
        );
        let media_type = media_type.trim();
        let media_type =
            if media_type.is_empty() || media_type.len() > 127 || media_type.contains(['\r', '\n'])
            {
                "application/octet-stream"
            } else {
                media_type
            };
        request
            .headers
            .insert("content-type".to_owned(), media_type.to_owned());
        request
            .headers
            .insert("x-filename".to_owned(), encode(name.trim()));
        request
            .headers
            .insert("x-agent-id".to_owned(), agent_id.to_owned());
        if let Some(topic) = topic_id {
            request
                .headers
                .insert("x-topic-id".to_owned(), topic.to_owned());
        }
        request.body = Some(bytes);
        let reply = self.authenticated(request, MAX_BODY_BYTES)?;
        let value = serde_json::from_slice(&reply.body)
            .map_err(|e| PlatformError::unexpected("the upload", e))?;
        let uploaded: Uploaded = serde_json::from_value(unwrap(value)?)
            .map_err(|e| PlatformError::unexpected("the upload", e))?;
        if !valid_id(&uploaded.id) {
            return Err(PlatformError::new(
                ErrorKind::Failed,
                "endue AI returned an invalid media identifier",
            ));
        }
        Ok(uploaded.id)
    }
}
