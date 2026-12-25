//! The files Mail's verbs carry (ADR 0950). What a message is to take along is checked before Mail
//! hears of it: each one a file the caller may read, as `computer.files.open` asks, and all of them
//! together what mail servers take. What a message carried is saved to a folder of its own in the
//! person's Downloads, the one place Mail's sandbox lets it write without a dialog.
//!
//! A write also opens a closed app, behind the person's windows: they asked for what it makes. A
//! read never does (ADR 0765).

use std::path::Path;
use std::time::{Duration, Instant};

use desk_bridge::{FsReadPermission, Permission};
use desk_sys::scripting::{App, Consent, MAIL_DRAFT, MAIL_SAVE, MAIL_SEND, Script, Scripting};
use serde_json::{Map, Value, json};

use super::browsers::{DESK, params};
use crate::handler::Core;

/// The most a message's files may weigh together: what the common mail servers take, once encoded.
pub(crate) const MOST_ATTACHED: u64 = 18 * 1024 * 1024;
/// How long an app a write opened gets to answer.
const OPENS_IN: Duration = Duration::from_secs(20);
const LOOK_EVERY: Duration = Duration::from_millis(100);

impl Core {
    /// The params `script` gets of `caller`'s `args`, with the files they name checked and the
    /// folder a message's own files go to.
    pub(super) fn script_params(
        &self,
        script: &Script,
        args: &Map<String, Value>,
        caller: &str,
    ) -> Result<Value, String> {
        let mut made = params(script, args);
        if script.id == MAIL_DRAFT.id || script.id == MAIL_SEND.id {
            if let Some(files) = args.get("attachments").and_then(Value::as_array) {
                made["attachments"] = json!(self.attached(files, caller)?);
            }
        } else if script.id == MAIL_SAVE.id {
            let id = args.get("id").and_then(Value::as_i64).unwrap_or_default();
            let folder = self.home().join("Downloads/endue").join(id.to_string());
            std::fs::create_dir_all(&folder)
                .map_err(|e| format!("{} cannot be made: {e}", folder.display()))?;
            made["folder"] = json!(folder);
        }
        Ok(made)
    }

    /// Each of `files` as the whole path of a file `caller` may read.
    fn attached(&self, files: &[Value], caller: &str) -> Result<Vec<String>, String> {
        let mut weight = 0;
        let mut out = Vec::new();
        for file in files.iter().filter_map(Value::as_str) {
            let read = Permission::FsRead(FsReadPermission {
                permission: Default::default(),
                paths: vec![file.to_owned()],
            });
            // What the desk's own runtime attaches, the person said yes to there.
            let path = if caller == DESK {
                Path::new(file).to_path_buf()
            } else {
                self.authorize(caller, &read, file).map_err(|e| e.message)?
            };
            let meta = std::fs::metadata(&path).map_err(|e| format!("{file}: {e}"))?;
            if !meta.is_file() {
                return Err(format!("{file} is not a file: name each file to attach."));
            }
            weight += meta.len();
            out.push(path.to_string_lossy().into_owned());
        }
        if weight > MOST_ATTACHED {
            let most = MOST_ATTACHED / (1024 * 1024);
            return Err(format!(
                "The files are {} MB together, and mail takes {most} MB. Tell the person, and \
                 offer to send fewer.",
                weight.div_ceil(1024 * 1024)
            ));
        }
        Ok(out)
    }

    /// macOS's answer for `app` once a write has opened it, when it was closed.
    pub(super) fn opened_for(
        &self,
        script: &Script,
        source: &dyn Scripting,
        app: App,
        consent: Consent,
    ) -> Result<Consent, String> {
        if consent != Consent::NotRunning || !script.writes {
            return Ok(consent);
        }
        if source.launch(app).is_err() {
            return Ok(consent);
        }
        let until = Instant::now() + OPENS_IN;
        loop {
            let now = source.consent(app, false).map_err(|e| e.message)?;
            if now != Consent::NotRunning || Instant::now() >= until || self.halted() {
                return Ok(now);
            }
            std::thread::sleep(LOOK_EVERY);
        }
    }
}
