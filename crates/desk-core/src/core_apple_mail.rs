//! The built-in connector `desk.apple-mail` (#1720, ADR 0818): the Mac's Mail as `message` items,
//! beside the OS calendar and contacts. It exists where the desk scripts macOS's apps (ADR 0765).
//! Connecting is the person's own step: Mail is opened behind their windows when it is closed, and
//! macOS's Automation prompt is shown once, right then. A sync runs the desk's own read-only script
//! (desk-sys `MAIL_INBOX`), kept with its `Stop` as every script run is; it never opens Mail, so
//! while Mail is closed the items stay as they were and the instance says why.

use std::collections::BTreeMap;
use std::thread;
use std::time::{Duration, Instant};

use desk_bridge::{BridgeError, ErrorCode};
use desk_sys::scripting::{App, Consent, MAIL_INBOX, Scripting};
use serde_json::{Value, json};

use crate::builtin_kinds::refused;
use crate::core_contacts::missing;
use crate::handler::{Core, error};
use crate::mail_items::{self, APPLE_MAIL, BODIES, DAYS, LIMIT};

/// How long connecting waits for Mail to open.
const OPENING: Duration = Duration::from_secs(20);
const POLL: Duration = Duration::from_millis(250);

/// Why a sync read nothing while Mail is closed.
pub(crate) const CLOSED: &str = "Mail is closed on this Mac: the messages it showed last stay \
    here, and new ones come once Mail is open again";

impl Core {
    /// Whether this desk can read the Mac's Mail: it scripts macOS's apps.
    pub(crate) fn has_apple_mail(&self) -> bool {
        self.scripting_source().is_some()
    }

    /// connector.connect of `desk.apple-mail`: Mail opened when closed, then macOS asked once.
    /// Why it cannot read when the person said no; an error when Mail does not open.
    pub(crate) fn apple_mail_access(&self) -> Result<Option<String>, BridgeError> {
        let source = self.scripting_source().ok_or_else(|| missing(APPLE_MAIL))?;
        let failed = |e: desk_sys::Error| error(e.code, e.message);
        let mut consent = source.consent(App::Mail, false).map_err(failed)?;
        if consent == Consent::NotRunning {
            source.launch(App::Mail).map_err(failed)?;
            consent = opened(source.as_ref())?;
        }
        if consent == Consent::NotAsked {
            consent = source.consent(App::Mail, true).map_err(failed)?;
        }
        Ok((consent != Consent::Granted).then(|| refused(APPLE_MAIL)))
    }

    /// The items Mail's inbox makes now; a message read whole before keeps its text.
    pub(crate) fn apple_mail_fresh(
        &self,
        existing: &BTreeMap<String, Value>,
    ) -> Result<BTreeMap<String, Value>, String> {
        let source = self
            .scripting_source()
            .ok_or_else(|| missing(APPLE_MAIL).message)?;
        match source.consent(App::Mail, false).map_err(|e| e.message)? {
            Consent::Granted => {}
            Consent::NotRunning => return Err(CLOSED.to_owned()),
            Consent::NotAsked | Consent::Denied => return Err(refused(APPLE_MAIL)),
        }
        let params = json!({ "days": DAYS, "limit": LIMIT, "bodies": BODIES });
        let answer = self.run_script(&MAIL_INBOX, &params)?;
        let mut fresh = mail_items::items(&answer)?;
        mail_items::keep_read(existing, &mut fresh);
        Ok(fresh)
    }
}

/// macOS's answer once Mail runs, waiting up to [`OPENING`] for it to open.
fn opened(source: &dyn Scripting) -> Result<Consent, BridgeError> {
    let start = Instant::now();
    loop {
        let consent = source
            .consent(App::Mail, false)
            .map_err(|e| error(e.code, e.message))?;
        if consent != Consent::NotRunning {
            return Ok(consent);
        }
        if start.elapsed() >= OPENING {
            let why = "Mail did not open on this Mac: open it, then connect again";
            return Err(error(ErrorCode::Timeout, why.to_owned()));
        }
        thread::sleep(POLL);
    }
}
