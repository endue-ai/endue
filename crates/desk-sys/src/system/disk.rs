//! The free space on the disk that holds the home folder (ADR 0625): Eris's feed tells the person
//! before it runs out. `statvfs` on Unix, `GetDiskFreeSpaceExW` on Windows; both answer what the
//! person may still write, not what only the system may.

use std::path::Path;

use crate::{Error, ErrorCode};

/// How many bytes the volume holds in all, and how many are free for the person now.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Disk {
    pub free: u64,
    pub total: u64,
}

/// The volume that holds the home folder; `unsupported` where there is no home folder.
pub fn home_disk() -> Result<Disk, Error> {
    let home = std::env::home_dir().ok_or_else(|| {
        Error::new(
            ErrorCode::Unsupported,
            "this computer names no home folder, so its disk cannot be read",
        )
    })?;
    disk_of(&home)
}

/// The volume that holds `path`. macOS's `statvfs` counts blocks in 32 bits, so a large disk
/// is read with `statfs` there, whose counts are 64 bits; the field types differ by platform, so the
/// conversions to `u64` stay even where they are no-ops.
#[cfg(unix)]
#[allow(clippy::useless_conversion, unsafe_code)]
pub fn disk_of(path: &Path) -> Result<Disk, Error> {
    use std::ffi::CString;
    use std::os::unix::ffi::OsStrExt;

    let c_path = CString::new(path.as_os_str().as_bytes())
        .map_err(|_| Error::new(ErrorCode::InvalidParams, "a path with a NUL in it"))?;
    #[cfg(target_os = "macos")]
    let (done, block, free, total) = {
        // SAFETY: statfs only writes into the zeroed struct it is handed, and reads the C string,
        // which lives until the call returns.
        let mut stat: libc::statfs = unsafe { std::mem::zeroed() };
        let done = unsafe { libc::statfs(c_path.as_ptr(), &mut stat) };
        (
            done,
            u64::from(stat.f_bsize),
            u64::from(stat.f_bavail),
            u64::from(stat.f_blocks),
        )
    };
    #[cfg(not(target_os = "macos"))]
    let (done, block, free, total) = {
        // SAFETY: as above, with statvfs.
        let mut stat: libc::statvfs = unsafe { std::mem::zeroed() };
        let done = unsafe { libc::statvfs(c_path.as_ptr(), &mut stat) };
        (
            done,
            u64::from(stat.f_frsize),
            u64::from(stat.f_bavail),
            u64::from(stat.f_blocks),
        )
    };
    if done != 0 {
        return Err(Error::io(&std::io::Error::last_os_error(), path.display()));
    }
    Ok(Disk {
        free: free.saturating_mul(block),
        total: total.saturating_mul(block),
    })
}

/// The volume that holds `path`.
#[cfg(windows)]
#[allow(unsafe_code)]
pub fn disk_of(path: &Path) -> Result<Disk, Error> {
    use std::os::windows::ffi::OsStrExt;
    use windows::Win32::Storage::FileSystem::GetDiskFreeSpaceExW;
    use windows::core::PCWSTR;

    let wide: Vec<u16> = path.as_os_str().encode_wide().chain([0]).collect();
    let (mut free, mut total) = (0u64, 0u64);
    // SAFETY: the path is NUL-terminated and outlives the call; the two counters are written once.
    unsafe {
        GetDiskFreeSpaceExW(
            PCWSTR(wide.as_ptr()),
            Some(&mut free),
            Some(&mut total),
            None,
        )
    }
    .map_err(|e| Error::new(ErrorCode::IoError, format!("{}: {e}", path.display())))?;
    Ok(Disk { free, total })
}

/// The volume that holds `path`.
#[cfg(not(any(unix, windows)))]
pub fn disk_of(_path: &Path) -> Result<Disk, Error> {
    Err(Error::new(
        ErrorCode::Unsupported,
        "the disk's free space is read on macOS, Windows and Linux only",
    ))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_disk_of_a_folder_here_has_room_within_its_size() {
        let disk = disk_of(&std::env::temp_dir()).unwrap();
        assert!(disk.total > 0);
        assert!(disk.free <= disk.total);
    }

    #[test]
    fn a_folder_that_is_not_there_is_an_error() {
        let gone = std::env::temp_dir().join("desk-sys-no-such-folder-for-the-disk");
        assert!(disk_of(&gone).is_err());
    }
}
