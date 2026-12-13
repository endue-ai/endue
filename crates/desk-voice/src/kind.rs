//! Which model: each has its source, its listing and the manifest the build ships.

use crate::model::HUB;

/// The sherpa-onnx release that serves 3D-Speaker's speaker models in ONNX (the tag's spelling is
/// the release's own).
const SPEAKER_RELEASE: &str =
    "https://github.com/k2-fsa/sherpa-onnx/releases/download/speaker-recongition-models";

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum Kind {
    /// Her voice, Qwen3-TTS CustomVoice (Apache-2.0).
    Voice,
    /// Her hearing where the system has no recogniser: whisper.cpp's `ggml-small-q5_1.bin` (MIT).
    Hearing,
    /// Whose voice a line is, for the voice check (ADR 0613): 3D-Speaker's ERes2Net base trained
    /// on 200,000 speakers (Apache-2.0). A release asset has no commit, so its version is the
    /// first 40 digits of its SHA-256, and it is never looked up again: a new one comes with a
    /// build.
    Speaker,
}

impl Kind {
    /// The model's repository on Hugging Face.
    pub(crate) fn id(self) -> &'static str {
        match self {
            Kind::Voice => "Qwen/Qwen3-TTS-12Hz-0.6B-CustomVoice",
            Kind::Hearing => "ggerganov/whisper.cpp",
            Kind::Speaker => "k2-fsa/sherpa-onnx",
        }
    }

    pub(crate) fn manifest(self) -> &'static str {
        match self {
            Kind::Voice => include_str!("model.json"),
            Kind::Hearing => include_str!("hearing.json"),
            Kind::Speaker => include_str!("speaker.json"),
        }
    }

    /// The build's manifest is the only release: no listing is asked for a newer one.
    pub(crate) fn pinned(self) -> bool {
        self == Kind::Speaker
    }

    /// Where a file of `revision` comes from: the Hub's file by commit (`resolve` for an LFS file
    /// named by its SHA-256, `raw` for a git blob), or the release asset.
    pub(crate) fn url(self, revision: &str, name: &str, lfs: bool) -> String {
        if self == Kind::Speaker {
            return format!("{SPEAKER_RELEASE}/{name}");
        }
        let route = if lfs { "resolve" } else { "raw" };
        format!("{HUB}/{}/{route}/{revision}/{name}", self.id())
    }
}
