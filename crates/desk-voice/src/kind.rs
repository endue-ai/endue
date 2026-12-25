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
    /// When the person's line has ended, from how it was said (ADR 0880): Pipecat's Smart Turn
    /// v3.2 (BSD-2-Clause), the unquantised file, whose int8 twin tract does not run right. Pinned
    /// to its Hub commit and never looked up again.
    Turn,
    /// What a text means, for Eris's memory (ADR 0994): hotchpotch's Bekko Embedding v1 a25m (MIT) as
    /// one GGUF file with its words. Pinned to its Hub commit and never looked up again.
    Meaning,
}

impl Kind {
    /// The model's repository on Hugging Face.
    pub(crate) fn id(self) -> &'static str {
        match self {
            Kind::Voice => "Qwen/Qwen3-TTS-12Hz-0.6B-CustomVoice",
            Kind::Hearing => "ggerganov/whisper.cpp",
            Kind::Speaker => "k2-fsa/sherpa-onnx",
            Kind::Turn => "pipecat-ai/smart-turn-v3",
            Kind::Meaning => "hotchpotch/bekko-embedding-v1-a25m-GGUF",
        }
    }

    pub(crate) fn manifest(self) -> &'static str {
        match self {
            Kind::Voice => include_str!("model.json"),
            Kind::Hearing => include_str!("hearing.json"),
            Kind::Speaker => include_str!("speaker.json"),
            Kind::Turn => include_str!("turn.json"),
            Kind::Meaning => include_str!("meaning.json"),
        }
    }

    /// Whether what a download cut short leaves is kept, to go on from next time. Not of the two
    /// that come on their own: nothing of the line-end model (ADR 0882), and of the memory model,
    /// four times its size, nothing once the person said no (ADR 0994).
    pub(crate) fn resumes(self, wanted: bool) -> bool {
        match self {
            Kind::Turn => false,
            Kind::Meaning => wanted,
            Kind::Voice | Kind::Hearing | Kind::Speaker => true,
        }
    }

    /// The build's manifest is the only release: no listing is asked for a newer one.
    pub(crate) fn pinned(self) -> bool {
        matches!(self, Kind::Speaker | Kind::Turn | Kind::Meaning)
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
