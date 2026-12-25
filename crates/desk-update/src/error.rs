//! Why the updater could not do something (ADR 0430). The kind is for code, which never reads the
//! sentence. The sentence is for the person, and it is all `Display` writes.

use std::fmt;

/// What went wrong, with the sentence that says so.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum UpdateError {
    /// The release origin was not reached, or did not answer as it should: another status, or more
    /// than a document or an artifact may take.
    Network(String),
    /// A document (a channel's index, a release's manifest, GitHub's list) does not read, or is not
    /// the one it should be: another channel's, another version's, or older than one already seen.
    Manifest(String),
    /// A signature does not check, or does not read. Nor may the updater's key.
    Signature(String),
    /// The artifact is not the one its manifest names: its length or its sha256 differs.
    Digest(String),
    /// A build is not for this desk: its artifact is signed for another version, the release needs
    /// a newer desk or has nothing for this one. Or this desk's own version is none.
    Version(String),
    /// The artifact is no package that can take this desk's place, or the desk is in no place that
    /// one can take.
    Package(String),
    /// A file or a folder could not be read or written.
    Disk(String),
    /// The OS or the person refused: a place the desk may not write, an administrator's prompt
    /// that was cancelled, or an installer or an administrator's step that failed.
    Refused(String),
    /// The build is in place, or ready to go in, and the desk could not restart into it.
    Restart(String),
    /// There is nothing to download, or nothing to install.
    Nothing(String),
}

impl UpdateError {
    /// The same kind, with its sentence after `what` ("the channel index").
    pub(crate) fn about(mut self, what: impl fmt::Display) -> Self {
        let (Self::Network(said)
        | Self::Manifest(said)
        | Self::Signature(said)
        | Self::Digest(said)
        | Self::Version(said)
        | Self::Package(said)
        | Self::Disk(said)
        | Self::Refused(said)
        | Self::Restart(said)
        | Self::Nothing(said)) = &mut self;
        *said = format!("{what}: {said}");
        self
    }
}

impl fmt::Display for UpdateError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        let (Self::Network(said)
        | Self::Manifest(said)
        | Self::Signature(said)
        | Self::Digest(said)
        | Self::Version(said)
        | Self::Package(said)
        | Self::Disk(said)
        | Self::Refused(said)
        | Self::Restart(said)
        | Self::Nothing(said)) = self;
        f.write_str(said)
    }
}

impl std::error::Error for UpdateError {}
