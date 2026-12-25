//! Speech into words, on this computer (FT-02, ADR 0406): a recogniser fed with a capture's own 20 ms
//! frames, which reports the words so far while it hears and the final words once the audio ends.
//! Who may capture is decided above this crate, as for `audio`; the recogniser asks the OS for its
//! own grant, and never sends audio off the computer: an OS recogniser that would is not offered.
//!
//! `os()` is the operating system's on-device recognition on macOS (`macos`), with on-device
//! recognition required. Windows and Linux have none the desk may use, so there it is the desk's
//! own (`local`, ADR 0492): whisper.cpp in a helper process, over a model downloaded only after the
//! person said yes. `fake` is a scripted recogniser for tests, here and in the crates above, and
//! `wer` counts word errors against recorded audio.
//!
//! A recognition may start with the person's own words (`Recogniser::start_with`, ADR 0696): the
//! names and phrases they use, most wanted first, which the recogniser favours as far as it can:
//! the first `MAX_WORDS` as the OS's contextual strings on macOS, the first `PROMPT_CHARS`
//! characters as whisper's prompt elsewhere. They stay on the computer with the audio.
//!
//! The final words may come with how sure the recogniser was of each (`Recognition::finish_sure`,
//! ADR 0876): the OS's on-device recognition on macOS says it for its final result; the others say
//! nothing.

use std::time::Duration;

use crate::Error;
pub use crate::audio::Authorization;

pub mod fake;
#[cfg(feature = "speech")]
mod helper;
#[cfg(feature = "speech")]
pub mod local;
#[cfg(all(feature = "speech", target_os = "macos"))]
mod macos;
pub mod wer;
#[cfg(feature = "speech")]
pub use helper::{command, wav, words};

/// How long the OS's `Recognition::finish` waits for the final words once the audio ended; the
/// local recogniser reads the whole line again and waits `local::FINAL_WAIT`.
pub const FINAL_WAIT: Duration = Duration::from_millis(1500);
/// The most characters a recognition reports; the rest is cut.
pub const MAX_CHARS: usize = 8000;
/// The most words the OS's recogniser takes on macOS: Apple asks for no more than 100 phrases.
pub const MAX_WORDS: usize = 100;
/// The most characters of words whisper takes as its prompt: the prompt holds n_text_ctx/2 (224)
/// tokens, and a Hangul syllable may take two of them.
pub const PROMPT_CHARS: usize = 200;

/// What a recognition calls with the words so far, on a thread of its own.
pub type OnWords = Box<dyn FnMut(String) + Send>;

/// Turns speech into words on this computer.
pub trait Recogniser: Send + Sync {
    /// Whether it recognises `lang` (`ko`, `en`, `ja`, `zh`, `fr` or `de`) on this device, without
    /// sending audio anywhere.
    fn supports(&self, lang: &str) -> bool;
    /// The OS's speech-recognition grant. Never prompts.
    fn authorization(&self) -> Authorization;
    /// Ask the OS once, showing its prompt if the person was never asked, and block until it
    /// answers. Returns the authorization afterwards.
    fn request_access(&self) -> Result<Authorization, Error>;
    /// Start recognising mono LINEAR16 at `sample_rate` in `lang`: `unsupported` for a language
    /// `supports` refuses, `permission_denied` unless the grant is `Authorized`. `on_words` hears the
    /// words so far until `finish` returns.
    fn start(
        &self,
        lang: &str,
        sample_rate: u32,
        on_words: OnWords,
    ) -> Result<Box<dyn Recognition>, Error>;
    /// `start`, favouring `words`, the person's own (names, phrases), most wanted first (ADR
    /// 0696). A recogniser with no way to take them starts without them.
    fn start_with(
        &self,
        lang: &str,
        sample_rate: u32,
        words: &[String],
        on_words: OnWords,
    ) -> Result<Box<dyn Recognition>, Error> {
        let _ = words;
        self.start(lang, sample_rate, on_words)
    }
    /// `start`, for other people's speech heard line by line (live subtitles, ADR 0850): with the
    /// punctuation the recogniser adds where it can, so a question ends in its mark. A recogniser
    /// with no punctuation of its own starts plain.
    fn start_punctuated(
        &self,
        lang: &str,
        sample_rate: u32,
        on_words: OnWords,
    ) -> Result<Box<dyn Recognition>, Error> {
        self.start(lang, sample_rate, on_words)
    }
}

/// The final words of a recognition, with how sure the recogniser was of each word (ADR 0876).
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Final {
    pub text: String,
    /// The words as the recogniser parted `text`, in order, each with its confidence from 0 to 1.
    /// Empty where the recogniser says none, or its final result never came.
    pub words: Vec<(String, f32)>,
}

impl Final {
    /// Words the recogniser said nothing of how sure it was.
    pub fn unsure_of_nothing(text: String) -> Self {
        Self {
            text,
            words: Vec::new(),
        }
    }
}

/// One running recognition. Dropping it without `finish` cancels it.
pub trait Recognition: Send {
    /// The next frame of the capture.
    fn feed(&mut self, samples: &[i16]);
    /// No more audio: the final words, waited for up to `FINAL_WAIT` (`local::FINAL_WAIT` for the
    /// local recogniser; the words so far when the recogniser is slower). `on_words` is not called after this returns.
    fn finish(self: Box<Self>) -> String;
    /// `finish`, with how sure the recogniser was of each word where it says (ADR 0876).
    fn finish_sure(self: Box<Self>) -> Final {
        Final::unsure_of_nothing(self.finish())
    }
}

/// This computer's recogniser: on-device speech recognition on macOS, where the app needs
/// `NSSpeechRecognitionUsageDescription` in its Info.plist before it calls `request_access`. The
/// desk's own elsewhere, which supports no language until its model is downloaded and approved.
#[cfg(feature = "speech")]
pub fn os() -> Option<Box<dyn Recogniser>> {
    #[cfg(target_os = "macos")]
    {
        Some(Box::new(macos::System))
    }
    #[cfg(not(target_os = "macos"))]
    {
        Some(Box::new(local::Local::installed()))
    }
}

/// The locale the OS's recogniser hears a desk language in (ADR 0493); `None` for a code that is
/// not one of the desk's six. The desk's Chinese is Simplified, as written in mainland China.
pub fn locale(lang: &str) -> Option<&'static str> {
    match lang {
        "ko" => Some("ko-KR"),
        "en" => Some("en-US"),
        "ja" => Some("ja-JP"),
        "zh" => Some("zh-CN"),
        "fr" => Some("fr-FR"),
        "de" => Some("de-DE"),
        _ => None,
    }
}

/// Words cut to `MAX_CHARS` characters, without surrounding space.
pub fn cut(words: &str) -> String {
    words.trim().chars().take(MAX_CHARS).collect()
}

/// The person's words as whisper's prompt: as many whole ones as fit in `PROMPT_CHARS`
/// characters, most wanted first, joined by commas; `None` without any.
pub fn prompt(words: &[String]) -> Option<String> {
    let mut out = String::new();
    for word in words.iter().map(|w| w.trim()).filter(|w| !w.is_empty()) {
        let joint = if out.is_empty() { "" } else { ", " };
        if out.chars().count() + joint.len() + word.chars().count() > PROMPT_CHARS {
            break;
        }
        out.push_str(joint);
        out.push_str(word);
    }
    (!out.is_empty()).then_some(out)
}
