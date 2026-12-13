//! Files that go with a line to an endue AI agent (ADR 0740): each one the person attached in the
//! agent's window, by path or as bytes, uploaded to their endue AI media before the line leaves;
//! the line carries the media's ids. A path is the person's own act in the window (the shell), so
//! only the shell attaches by path, as only the person's surfaces attach paths for Eris (#721).

use base64::Engine;
use desk_bridge::{BrainAttachment, BridgeError, ErrorCode};
use desk_platform::{MAX_MEDIA, Platform};

use crate::core_studio::{failed, invalid};
use crate::handler::{Core, error};
use crate::media_types::media_type;

/// The most files one line carries from the desk.
const MOST: usize = 10;

impl Core {
    /// Upload what `caller` attached; the media's ids, in order.
    pub(crate) fn upload_attachments(
        &self,
        platform: &Platform,
        caller: &str,
        agent_id: &str,
        topic_id: Option<&str>,
        given: &[BrainAttachment],
    ) -> Result<Vec<String>, BridgeError> {
        if given.len() > MOST {
            return Err(invalid("Attach at most 10 files to one line."));
        }
        let mut ids = Vec::with_capacity(given.len());
        for attachment in given {
            let (name, kind, bytes) = match attachment {
                BrainAttachment::BrainAttachedFile(file) => {
                    if caller != "desk" {
                        return Err(error(
                            ErrorCode::PermissionDenied,
                            "Only the person attaches files by path.".to_owned(),
                        ));
                    }
                    self.attached_file(&file.path)?
                }
                BrainAttachment::BrainAttachedBytes(bytes) => {
                    let decoded = base64::engine::general_purpose::STANDARD
                        .decode(&bytes.data)
                        .map_err(|_| invalid(&format!("{} is not base64.", bytes.name)))?;
                    (bytes.name.clone(), bytes.media_type.clone(), decoded)
                }
            };
            let id = platform
                .upload_media(agent_id, topic_id, &name, &kind, bytes)
                .map_err(failed)?;
            ids.push(id);
        }
        Ok(ids)
    }

    /// A file by its path: its name, media type and bytes, at most endue AI's limit.
    fn attached_file(&self, path: &str) -> Result<(String, String, Vec<u8>), BridgeError> {
        let shown = crate::paths::normalize(path)
            .ok_or_else(|| invalid(&format!("Not a rooted path: {path}")))?;
        let name = shown.rsplit('/').next().unwrap_or(&shown).to_owned();
        let real = self
            .resolve(&shown)
            .map_err(|_| invalid(&format!("{shown} could not be found.")))?;
        let meta = std::fs::metadata(&real)
            .map_err(|_| invalid(&format!("{shown} could not be read.")))?;
        if !meta.is_file() {
            return Err(invalid(&format!("{shown} is not a file.")));
        }
        if usize::try_from(meta.len()).unwrap_or(usize::MAX) > MAX_MEDIA {
            return Err(invalid(&format!(
                "{name} is larger than endue AI takes (50 MiB)."
            )));
        }
        let bytes =
            std::fs::read(&real).map_err(|_| invalid(&format!("{shown} could not be read.")))?;
        Ok((name.clone(), media_type(&name).to_owned(), bytes))
    }
}
