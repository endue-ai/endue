//! The disks the person can eject and the Trash (ADR 0662): list the ejectable disks, eject one,
//! and empty the Trash, as the Finder's sidebar and its Empty Trash do. Who may do which, and when
//! the person is asked, is decided above this crate; here [`Volumes`] only does it.
//!
//! `os()` is macOS's own tools by their full paths (`volumes_mac`), and on Linux, Windows and any
//! other platform a [`Volumes`] whose every call is `unsupported`, in words that say where the
//! person can do it. [`FakeVolumes`] is disks and a Trash in memory, for tests here and above: no
//! test empties a real Trash or ejects a real disk.

use std::path::{Path, PathBuf};
use std::sync::Arc;

use crate::{Error, ErrorCode};

pub use crate::volumes_fake::{Call, FakeVolumes};
#[cfg(target_os = "macos")]
pub use crate::volumes_mac::MacVolumes;
pub use crate::volumes_mac::{eject_command, ejectable_from, empty_trash_command, trash_count};

/// A disk that can be ejected: its name and where it is mounted.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Volume {
    pub name: String,
    pub path: PathBuf,
}

/// The ejectable disks and the Trash.
pub trait Volumes: Send + Sync {
    /// The disks that can be ejected now: disk images and external or removable disks. Never the
    /// startup disk.
    fn ejectable(&self) -> Result<Vec<Volume>, Error>;

    /// Eject the disk mounted at `path`. When the system refuses (a program still uses it), its
    /// refusal is the error, as it said it; nothing is forced.
    fn eject(&self, path: &Path) -> Result<(), Error>;

    /// Empty the Trash; answers how many items it held.
    fn empty_trash(&self) -> Result<u64, Error>;
}

/// The disk mounted at `path` among the ejectable ones, or `not_found`.
pub fn find(volumes: &dyn Volumes, path: &Path) -> Result<Volume, Error> {
    let wanted = path.components().collect::<PathBuf>();
    volumes
        .ejectable()?
        .into_iter()
        .find(|volume| volume.path == wanted)
        .ok_or_else(|| {
            let none = format!(
                "no disk that can be ejected is mounted at {}",
                path.display()
            );
            Error::new(ErrorCode::NotFound, none)
        })
}

/// This computer's: macOS's tools, `unsupported` elsewhere.
pub fn os() -> Arc<dyn Volumes> {
    #[cfg(target_os = "macos")]
    {
        Arc::new(MacVolumes)
    }
    #[cfg(not(target_os = "macos"))]
    {
        Arc::new(Unsupported)
    }
}

/// A computer where the desk cannot reach its disks or its Trash: every call is `unsupported`.
#[derive(Debug, Default, Clone, Copy)]
pub struct Unsupported;

fn unsupported<T>(what: &str) -> Result<T, Error> {
    Err(Error::new(
        ErrorCode::Unsupported,
        format!("{what} is reachable on macOS only: use the file manager on this computer"),
    ))
}

impl Volumes for Unsupported {
    fn ejectable(&self) -> Result<Vec<Volume>, Error> {
        unsupported("listing the disks that can be ejected")
    }
    fn eject(&self, _: &Path) -> Result<(), Error> {
        unsupported("ejecting a disk")
    }
    fn empty_trash(&self) -> Result<u64, Error> {
        unsupported("emptying the Trash")
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_computer_without_a_way_is_unsupported() {
        let none = Unsupported;
        assert_eq!(none.ejectable().unwrap_err().code, ErrorCode::Unsupported);
        let eject = none.eject(Path::new("/Volumes/Disk")).unwrap_err();
        assert_eq!(eject.code, ErrorCode::Unsupported);
        assert!(eject.message.contains("file manager"), "{eject}");
        assert_eq!(none.empty_trash().unwrap_err().code, ErrorCode::Unsupported);
    }

    #[test]
    fn find_names_only_an_ejectable_disk() {
        let fake = FakeVolumes::new().with_volume("Installer", "/Volumes/Installer");
        let found = find(&fake, Path::new("/Volumes/Installer/")).unwrap();
        assert_eq!(found.name, "Installer");
        let missing = find(&fake, Path::new("/")).unwrap_err();
        assert_eq!(missing.code, ErrorCode::NotFound);
    }
}
