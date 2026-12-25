//! Eris's voice through endue AI (ADR 0515, amending ADR 0406): signed in, and with the person's
//! cloud voice on, the audio of one spoken turn is written down by endue AI and each sentence of
//! her reply is spoken by her own voice there. The token stays here; the page hands over the
//! audio in base64 and gets the words or the audio back. Every miss is typed, so the page goes on
//! instead of waiting, with the device's own words for the turn and her sentence as soul text only
//! (ADR 0827): signed out, closed for the person (or no Eris on the account), a language endue AI
//! does not have (ADR 0874), a turn or sentence outside endue AI's limits, which never leaves the
//! desk, or offline and slow.

use std::sync::{Arc, Mutex, PoisonError};
use std::time::{Duration, Instant};

use desk_platform::{
    ErrorKind, Platform, PlatformError, VoiceAudio, VoiceLang, VoiceRefusal, dictation_fits,
    speech_fits, voice_closed, voice_refusal,
};

use crate::handler::Core;

/// How long "who is her agent" is kept: an account's agent rarely changes, and endue AI's answer
/// that it is gone (not found, or forbidden) forgets it at once.
const KEPT: Duration = Duration::from_secs(600);
/// How long "the account has no Eris" is kept: one made on endue AI is found within a minute.
const KEPT_NONE: Duration = Duration::from_secs(60);

/// Why endue AI did not hear or speak a turn.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum VoiceMiss {
    /// No endue account is signed in.
    SignedOut,
    /// endue AI has voice closed for the person, or the account has no Eris.
    Closed,
    /// A language endue AI does not hear or speak: the desk's own refusal for a language that is
    /// not one of the desk's, or endue AI's 400 to a call within every limit the desk knows.
    Unsupported,
    /// A turn or sentence outside endue AI's limits (too short, too long, nothing to say), which
    /// the desk does not send, or one endue AI refused for its text: it tells nothing of the
    /// language and is not asked for again.
    Invalid,
    /// Offline, slow or failed, with why for the log.
    Failed(String),
}

impl VoiceMiss {
    /// The miss as the page reads it.
    pub fn reason(&self) -> &'static str {
        match self {
            Self::SignedOut => "signed_out",
            Self::Closed => "closed",
            Self::Unsupported => "unsupported",
            Self::Invalid => "invalid",
            Self::Failed(_) => "failed",
        }
    }
}

fn missed(e: PlatformError) -> VoiceMiss {
    if voice_closed(&e) {
        return VoiceMiss::Closed;
    }
    match voice_refusal(&e) {
        Some(VoiceRefusal::Language) => return VoiceMiss::Unsupported,
        Some(VoiceRefusal::Value) => return VoiceMiss::Invalid,
        None => {}
    }
    match e.kind {
        ErrorKind::SignedOut => VoiceMiss::SignedOut,
        ErrorKind::Forbidden => VoiceMiss::Closed,
        _ => VoiceMiss::Failed(e.message),
    }
}

/// Her agent's id, by whom it was found for (`Core::voice_key`) and when.
struct Found {
    core: String,
    at: Instant,
    agent: Option<String>,
}

/// The agent each core of this process last found, for ten minutes.
static FOUND: Mutex<Vec<Found>> = Mutex::new(Vec::new());

/// One "who is her agent" on the network at a time: a sentence asked meanwhile waits for its
/// answer instead of asking again. `FOUND` is never held across the network.
static ASKING: Mutex<()> = Mutex::new(());

/// Whether what was found is still kept at `now`.
fn fresh(found: &Found, now: Instant) -> bool {
    let kept = if found.agent.is_some() {
        KEPT
    } else {
        KEPT_NONE
    };
    now.saturating_duration_since(found.at) < kept
}

/// The agent found for `key` and still kept: `Some(None)` when it found the account has none.
fn kept_agent(key: &str) -> Option<Option<String>> {
    let now = Instant::now();
    FOUND
        .lock()
        .unwrap_or_else(PoisonError::into_inner)
        .iter()
        .find(|f| f.core == key && fresh(f, now))
        .map(|f| f.agent.clone())
}

/// The desk language of `code` (`ko`, `en-US`); any other is never asked of endue AI.
fn language(code: &str) -> Result<VoiceLang, VoiceMiss> {
    let base = code.split(['-', '_']).next().unwrap_or_default();
    VoiceLang::parse(&base.to_ascii_lowercase()).ok_or(VoiceMiss::Unsupported)
}

impl Core {
    /// Whom her agent is found for: this core, on this endue AI, for this account. Kept ten
    /// minutes, it must not pass to another account, nor to a core made later at the same address.
    fn voice_key(&self, platform: &Platform) -> String {
        let account = self
            .account
            .as_ref()
            .and_then(|a| a.status().profile)
            .and_then(|p| p.email)
            .unwrap_or_default();
        let core = std::ptr::from_ref(self).addr();
        format!("{core}|{}|{account}", platform.base_url())
    }

    fn voice_platform(&self) -> Result<Arc<Platform>, VoiceMiss> {
        self.studio
            .platform(self.account.as_ref())
            .ok_or(VoiceMiss::SignedOut)
    }

    /// Her agent on endue AI, asked at most once in ten minutes.
    fn eris_agent(&self, platform: &Platform) -> Result<String, VoiceMiss> {
        let key = self.voice_key(platform);
        if let Some(kept) = kept_agent(&key) {
            return kept.ok_or(VoiceMiss::Closed);
        }
        let _asking = ASKING.lock().unwrap_or_else(PoisonError::into_inner);
        // Found while this one waited its turn.
        if let Some(kept) = kept_agent(&key) {
            return kept.ok_or(VoiceMiss::Closed);
        }
        let agent = platform.eris().map_err(missed)?.map(|eris| eris.agent_id);
        let mut found = FOUND.lock().unwrap_or_else(PoisonError::into_inner);
        found.retain(|f| f.core != key);
        found.push(Found {
            core: key,
            at: Instant::now(),
            agent: agent.clone(),
        });
        agent.ok_or(VoiceMiss::Closed)
    }

    fn forget_eris_agent(&self, platform: &Platform) {
        let key = self.voice_key(platform);
        FOUND
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .retain(|f| f.core != key);
    }

    /// Whether the desk may ask endue AI at all: an endue account is signed in (or the platform
    /// was given, as in tests).
    pub fn endue_voice_ready(&self) -> bool {
        match &self.account {
            Some(account) => account.token().is_some(),
            None => self.studio.platform(None).is_some(),
        }
    }

    /// Finds her agent on endue AI ahead of her first sentence, as her ear opens, so the sentence
    /// waits only for her voice. Signed out, or with her agent kept, it asks nothing.
    pub fn endue_voice_warm(&self) {
        if !self.endue_voice_ready() {
            return;
        }
        if let Ok(platform) = self.voice_platform() {
            let _ = self.eris_agent(&platform);
        }
    }

    /// The words of one spoken turn: `wav` is a 16 kHz mono WAV in base64, `duration_ms` long, in
    /// language `lang` (`ko`, `en-US`, ...).
    pub fn endue_dictate(
        &self,
        wav: &str,
        duration_ms: u32,
        lang: &str,
    ) -> Result<String, VoiceMiss> {
        let lang = language(lang)?;
        if !dictation_fits(wav, duration_ms) {
            return Err(VoiceMiss::Invalid);
        }
        let platform = self.voice_platform()?;
        let words = platform.dictate(wav, duration_ms, lang).map_err(missed)?;
        Ok(words.trim().to_owned())
    }

    /// One sentence of her reply in her voice on endue AI; `seq` numbers the sentences of a reply.
    pub fn endue_speech(&self, text: &str, lang: &str, seq: u32) -> Result<VoiceAudio, VoiceMiss> {
        let lang = language(lang)?;
        let text = text.trim();
        if !speech_fits(text) {
            return Err(VoiceMiss::Invalid);
        }
        let platform = self.voice_platform()?;
        let agent = self.eris_agent(&platform)?;
        platform.speech(&agent, text, lang, seq).map_err(|e| {
            if matches!(e.kind, ErrorKind::NotFound | ErrorKind::Forbidden) {
                self.forget_eris_agent(&platform);
            }
            missed(e)
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn found(agent: Option<&str>) -> (Found, Instant) {
        let at = Instant::now();
        let agent = agent.map(str::to_owned);
        let core = String::new();
        (Found { core, at, agent }, at)
    }

    #[test]
    fn her_agent_is_kept_for_ten_minutes() {
        let (agent, at) = found(Some("ag_eris"));
        let after = |secs: u64| at + Duration::from_secs(secs);
        assert!(fresh(&agent, at));
        assert!(fresh(&agent, after(9 * 60 + 59)));
        assert!(!fresh(&agent, after(10 * 60)));
        assert!(!fresh(&agent, after(60 * 60)));
        // A clock that reads earlier than the find keeps it.
        let later = Found {
            at: after(5),
            ..agent
        };
        assert!(fresh(&later, at));
    }

    #[test]
    fn an_account_without_eris_is_asked_again_after_a_minute() {
        let (none, at) = found(None);
        assert!(fresh(&none, at + Duration::from_secs(59)));
        assert!(!fresh(&none, at + Duration::from_secs(60)));
    }
}
