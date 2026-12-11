//! Eris's voice through endue AI (ADR 0515, amending ADR 0406): signed in, and with the person's
//! cloud voice on, the audio of one spoken turn is written down by endue AI and each sentence of
//! her reply is spoken by her own voice there. The token stays here; the page hands over the
//! audio in base64 and gets the words or the audio back. Every miss is typed, so the page keeps
//! the desk's own words and voice instead of waiting: signed out, closed for the person (or no
//! Eris on the account), a language endue AI does not hear, or offline and slow.

use std::sync::{Arc, Mutex, PoisonError};
use std::time::{Duration, Instant};

use desk_platform::{
    ErrorKind, MAX_DICTATION_MS, MIN_DICTATION_MS, Platform, PlatformError, VoiceAudio, VoiceLang,
    voice_closed,
};

use crate::handler::Core;

/// The longest sentence endue AI speaks at once.
pub const MAX_SPOKEN_CHARS: usize = 1_000;
/// How long "who is her agent" is kept, so a reply of many sentences asks once.
const KEPT: Duration = Duration::from_secs(60);

/// Why endue AI did not hear or speak a turn.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum VoiceMiss {
    /// No endue account is signed in.
    SignedOut,
    /// endue AI has voice closed for the person, or the account has no Eris.
    Closed,
    /// A language endue AI does not hear or speak, or a turn it would not take.
    Unsupported,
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
            Self::Failed(_) => "failed",
        }
    }
}

fn missed(e: PlatformError) -> VoiceMiss {
    if voice_closed(&e) {
        return VoiceMiss::Closed;
    }
    match e.kind {
        ErrorKind::SignedOut => VoiceMiss::SignedOut,
        ErrorKind::Forbidden => VoiceMiss::Closed,
        _ => VoiceMiss::Failed(e.message),
    }
}

/// Her agent's id, by the core that asked and when.
struct Found {
    core: usize,
    at: Instant,
    agent: Option<String>,
}

/// The agent each core of this process last found, for a minute.
static FOUND: Mutex<Vec<Found>> = Mutex::new(Vec::new());

fn language(code: &str) -> Result<VoiceLang, VoiceMiss> {
    let base = code.split(['-', '_']).next().unwrap_or_default();
    VoiceLang::parse(&base.to_ascii_lowercase()).ok_or(VoiceMiss::Unsupported)
}

impl Core {
    fn voice_key(&self) -> usize {
        std::ptr::from_ref(self).addr()
    }

    fn voice_platform(&self) -> Result<Arc<Platform>, VoiceMiss> {
        self.studio
            .platform(self.account.as_ref())
            .ok_or(VoiceMiss::SignedOut)
    }

    /// Her agent on endue AI, asked at most once a minute.
    fn eris_agent(&self, platform: &Platform) -> Result<String, VoiceMiss> {
        let key = self.voice_key();
        let mut found = FOUND.lock().unwrap_or_else(PoisonError::into_inner);
        if let Some(kept) = found
            .iter()
            .find(|f| f.core == key && f.at.elapsed() < KEPT)
        {
            return kept.agent.clone().ok_or(VoiceMiss::Closed);
        }
        let agent = platform.eris().map_err(missed)?.map(|eris| eris.agent_id);
        found.retain(|f| f.core != key);
        found.push(Found {
            core: key,
            at: Instant::now(),
            agent: agent.clone(),
        });
        agent.ok_or(VoiceMiss::Closed)
    }

    fn forget_eris_agent(&self) {
        let key = self.voice_key();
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

    /// The words of one spoken turn: `wav` is a 16 kHz mono WAV in base64, `duration_ms` long, in
    /// language `lang` (`ko`, `en-US`, ...).
    pub fn endue_dictate(
        &self,
        wav: &str,
        duration_ms: u32,
        lang: &str,
    ) -> Result<String, VoiceMiss> {
        let lang = language(lang)?;
        if !(MIN_DICTATION_MS..=MAX_DICTATION_MS).contains(&duration_ms) || wav.is_empty() {
            return Err(VoiceMiss::Unsupported);
        }
        let platform = self.voice_platform()?;
        let words = platform.dictate(wav, duration_ms, lang).map_err(missed)?;
        Ok(words.trim().to_owned())
    }

    /// One sentence of her reply in her voice on endue AI; `seq` numbers the sentences of a reply.
    pub fn endue_speech(&self, text: &str, lang: &str, seq: u32) -> Result<VoiceAudio, VoiceMiss> {
        let lang = language(lang)?;
        let text = text.trim();
        if text.is_empty() || text.chars().count() > MAX_SPOKEN_CHARS {
            return Err(VoiceMiss::Unsupported);
        }
        let platform = self.voice_platform()?;
        let agent = self.eris_agent(&platform)?;
        platform.speech(&agent, text, lang, seq).map_err(|e| {
            if matches!(e.kind, ErrorKind::NotFound | ErrorKind::Forbidden) {
                self.forget_eris_agent();
            }
            missed(e)
        })
    }
}
