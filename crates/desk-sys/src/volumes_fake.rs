//! Disks and a Trash in memory, for tests here and in the crates above. It ejects only a disk it
//! holds, and a disk marked `busy` refuses as the system does, in its own words; emptying the Trash
//! answers how many items it held and leaves it empty. `calls` records every eject and emptying.

use std::path::{Path, PathBuf};
use std::sync::{Mutex, MutexGuard};

use crate::volumes::{Volume, Volumes};
use crate::{Error, ErrorCode};

/// An eject or an emptying the fake was asked for, in order.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Call {
    Eject(PathBuf),
    EmptyTrash,
}

#[derive(Debug, Default)]
struct Inner {
    volumes: Vec<Volume>,
    busy: Vec<PathBuf>,
    trash: u64,
    calls: Vec<Call>,
}

/// No disks and an empty Trash until `with_volume` and `with_trash`.
#[derive(Debug, Default)]
pub struct FakeVolumes {
    inner: Mutex<Inner>,
}

impl FakeVolumes {
    pub fn new() -> Self {
        Self::default()
    }

    /// A disk named `name` mounted at `path`.
    pub fn with_volume(self, name: &str, path: &str) -> Self {
        self.lock().volumes.push(Volume {
            name: name.to_owned(),
            path: PathBuf::from(path),
        });
        self
    }

    /// The disk at `path` refuses to eject, as one a program still uses does.
    pub fn with_busy(self, path: &str) -> Self {
        self.lock().busy.push(PathBuf::from(path));
        self
    }

    /// `items` in the Trash.
    pub fn with_trash(self, items: u64) -> Self {
        self.lock().trash = items;
        self
    }

    /// The disks mounted now.
    pub fn mounted(&self) -> Vec<Volume> {
        self.lock().volumes.clone()
    }

    /// How many items the Trash holds now.
    pub fn trash(&self) -> u64 {
        self.lock().trash
    }

    pub fn calls(&self) -> Vec<Call> {
        self.lock().calls.clone()
    }

    fn lock(&self) -> MutexGuard<'_, Inner> {
        self.inner.lock().unwrap_or_else(|e| e.into_inner())
    }
}

impl Volumes for FakeVolumes {
    fn ejectable(&self) -> Result<Vec<Volume>, Error> {
        Ok(self.mounted())
    }

    fn eject(&self, path: &Path) -> Result<(), Error> {
        let mut inner = self.lock();
        inner.calls.push(Call::Eject(path.to_path_buf()));
        if inner.busy.iter().any(|busy| busy == path) {
            let said = format!(
                "Volume on {} failed to unmount: dissented by PID 4242 (/Applications/Preview.app)",
                path.display()
            );
            return Err(Error::new(ErrorCode::IoError, said));
        }
        let before = inner.volumes.len();
        inner.volumes.retain(|volume| volume.path != path);
        if inner.volumes.len() == before {
            let none = format!("no disk is mounted at {}", path.display());
            return Err(Error::new(ErrorCode::NotFound, none));
        }
        Ok(())
    }

    fn empty_trash(&self) -> Result<u64, Error> {
        let mut inner = self.lock();
        inner.calls.push(Call::EmptyTrash);
        Ok(std::mem::take(&mut inner.trash))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn it_ejects_what_it_holds_and_a_busy_disk_refuses_in_its_own_words() {
        let fake = FakeVolumes::new()
            .with_volume("Installer", "/Volumes/Installer")
            .with_volume("Backup", "/Volumes/Backup")
            .with_busy("/Volumes/Backup");
        fake.eject(Path::new("/Volumes/Installer")).unwrap();
        let refused = fake.eject(Path::new("/Volumes/Backup")).unwrap_err();
        assert!(refused.message.contains("dissented"), "{refused}");
        assert_eq!(fake.mounted().len(), 1);
        let gone = fake.eject(Path::new("/Volumes/Installer")).unwrap_err();
        assert_eq!(gone.code, ErrorCode::NotFound);
    }

    #[test]
    fn emptying_answers_what_the_trash_held() {
        let fake = FakeVolumes::new().with_trash(3);
        assert_eq!(fake.empty_trash().unwrap(), 3);
        assert_eq!(fake.trash(), 0);
        assert_eq!(fake.calls(), [Call::EmptyTrash]);
    }
}
