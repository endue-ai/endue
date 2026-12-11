//! The OS process table, read only (#869): each process's id, parent, executable, name and working
//! folder, from the OS's own tables (`/proc` on Linux, libproc on macOS). Reading starts no program
//! and signals none. A process the desk may not look into (another user's) is listed with what the
//! OS answers for it, or left out when it answers nothing. Elsewhere the table is `unsupported`.

use std::path::PathBuf;

use crate::Error;

/// One process as the OS lists it.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct ProcessInfo {
    pub pid: u32,
    /// Its parent; none for the first process, or when the OS does not say.
    pub parent: Option<u32>,
    /// The program file it runs, links resolved.
    pub executable: Option<PathBuf>,
    /// The name it runs under (the file name it was started as, or the one it gave itself).
    pub name: Option<String>,
    /// Its working folder.
    pub cwd: Option<PathBuf>,
}

impl ProcessInfo {
    /// Whether it runs the program `program`: its executable's file name or its own name.
    pub fn runs(&self, program: &str) -> bool {
        let file = self
            .executable
            .as_deref()
            .and_then(|p| p.file_name())
            .and_then(|n| n.to_str());
        file == Some(program) || self.name.as_deref() == Some(program)
    }
}

/// Every process the OS lists now, by process id.
pub fn table() -> Result<Vec<ProcessInfo>, Error> {
    let mut all = os::table()?;
    all.sort_by_key(|p| p.pid);
    Ok(all)
}

#[cfg(target_os = "linux")]
mod os {
    use std::fs;
    use std::path::Path;

    use super::ProcessInfo;
    use crate::Error;

    pub(super) fn table() -> Result<Vec<ProcessInfo>, Error> {
        let entries = fs::read_dir("/proc").map_err(|e| Error::io(&e, "/proc"))?;
        Ok(entries
            .flatten()
            .filter_map(|entry| entry.file_name().to_str()?.parse::<u32>().ok())
            .filter_map(|pid| read(&Path::new("/proc").join(pid.to_string()), pid))
            .collect())
    }

    /// One process from its folder; none once it has gone.
    fn read(dir: &Path, pid: u32) -> Option<ProcessInfo> {
        let stat = fs::read_to_string(dir.join("stat")).ok()?;
        Some(ProcessInfo {
            pid,
            parent: parent(&stat),
            executable: fs::read_link(dir.join("exe")).ok(),
            name: fs::read_to_string(dir.join("comm"))
                .ok()
                .map(|n| n.trim_end_matches('\n').to_owned())
                .filter(|n| !n.is_empty()),
            cwd: fs::read_link(dir.join("cwd")).ok(),
        })
    }

    /// The parent in `stat`: the field after the state, past the name in parentheses (which may
    /// hold spaces and parentheses itself).
    pub(super) fn parent(stat: &str) -> Option<u32> {
        let rest = &stat[stat.rfind(')')? + 1..];
        let ppid: u32 = rest.split_whitespace().nth(1)?.parse().ok()?;
        (ppid != 0).then_some(ppid)
    }

    #[cfg(test)]
    mod tests {
        #[test]
        fn the_parent_is_read_past_a_name_with_spaces_and_parentheses() {
            let stat = "4242 (my (odd) prog) S 17 4242 17 0 -1 4194560";
            assert_eq!(super::parent(stat), Some(17));
            assert_eq!(super::parent("1 (init) S 0 1 1"), None);
            assert_eq!(super::parent("garbage"), None);
        }
    }
}

// libproc's C calls, each on a buffer of the size it is told.
#[cfg(target_os = "macos")]
#[allow(unsafe_code)]
mod os {
    use std::ffi::{CStr, OsStr, c_int, c_void};
    use std::mem::{MaybeUninit, size_of};
    use std::os::unix::ffi::OsStrExt;
    use std::path::PathBuf;

    use super::ProcessInfo;
    use crate::{Error, ErrorCode};

    pub(super) fn table() -> Result<Vec<ProcessInfo>, Error> {
        Ok(pids()?.into_iter().filter_map(read).collect())
    }

    /// Every process id, read into a buffer with room for some more than were counted.
    fn pids() -> Result<Vec<u32>, Error> {
        // SAFETY: a null buffer asks only for the count.
        let count = unsafe { libc::proc_listallpids(std::ptr::null_mut(), 0) };
        if count <= 0 {
            return Err(Error::new(ErrorCode::Internal, "the process list is empty"));
        }
        let room = usize::try_from(count).unwrap_or(0) + 64;
        let mut pids: Vec<c_int> = vec![0; room];
        let bytes = c_int::try_from(room * size_of::<c_int>()).unwrap_or(c_int::MAX);
        // SAFETY: the buffer holds `bytes` bytes of c_int.
        let got = unsafe { libc::proc_listallpids(pids.as_mut_ptr().cast::<c_void>(), bytes) };
        let got = usize::try_from(got).unwrap_or(0).min(room);
        pids.truncate(got);
        Ok(pids
            .into_iter()
            .filter_map(|p| u32::try_from(p).ok())
            .filter(|p| *p != 0)
            .collect())
    }

    /// `flavor`'s record of `pid`, when the OS answers it whole.
    fn info<T>(pid: c_int, flavor: c_int) -> Option<T> {
        let mut out = MaybeUninit::<T>::zeroed();
        let size = c_int::try_from(size_of::<T>()).ok()?;
        // SAFETY: the buffer is `size` bytes of a plain C struct the OS fills.
        let got = unsafe { libc::proc_pidinfo(pid, flavor, 0, out.as_mut_ptr().cast(), size) };
        // SAFETY: the OS wrote the whole struct, and every bit pattern is valid for it.
        (got == size).then(|| unsafe { out.assume_init() })
    }

    fn read(pid: u32) -> Option<ProcessInfo> {
        let id = c_int::try_from(pid).ok()?;
        let bsd: libc::proc_bsdinfo = info(id, libc::PROC_PIDTBSDINFO)?;
        let name = text(&bsd.pbi_name).or_else(|| text(&bsd.pbi_comm));
        let cwd: Option<libc::proc_vnodepathinfo> = info(id, libc::PROC_PIDVNODEPATHINFO);
        let cwd = cwd.and_then(|v| {
            // SAFETY: vip_path is MAXPATHLEN c_chars laid out as 32 rows of 32.
            let flat: &[libc::c_char; 1024] =
                unsafe { &*v.pvi_cdir.vip_path.as_ptr().cast::<[libc::c_char; 1024]>() };
            path(flat)
        });
        Some(ProcessInfo {
            pid,
            parent: (bsd.pbi_ppid != 0).then_some(bsd.pbi_ppid),
            executable: executable(id),
            name,
            cwd,
        })
    }

    fn executable(pid: c_int) -> Option<PathBuf> {
        let mut buffer = vec![0u8; usize::try_from(libc::PROC_PIDPATHINFO_MAXSIZE).ok()?];
        let size = u32::try_from(buffer.len()).ok()?;
        // SAFETY: the buffer holds `size` bytes.
        let got = unsafe { libc::proc_pidpath(pid, buffer.as_mut_ptr().cast(), size) };
        let got = usize::try_from(got).ok().filter(|n| *n > 0)?;
        Some(PathBuf::from(OsStr::from_bytes(&buffer[..got])))
    }

    fn bytes(chars: &[libc::c_char]) -> &[u8] {
        // SAFETY: c_char and u8 have the same size and alignment.
        unsafe { std::slice::from_raw_parts(chars.as_ptr().cast::<u8>(), chars.len()) }
    }

    fn text(chars: &[libc::c_char]) -> Option<String> {
        let name = CStr::from_bytes_until_nul(bytes(chars)).ok()?;
        let name = name.to_str().ok()?;
        (!name.is_empty()).then(|| name.to_owned())
    }

    fn path(chars: &[libc::c_char]) -> Option<PathBuf> {
        let path = CStr::from_bytes_until_nul(bytes(chars)).ok()?;
        let path = OsStr::from_bytes(path.to_bytes());
        (!path.is_empty()).then(|| PathBuf::from(path))
    }
}

#[cfg(not(any(target_os = "linux", target_os = "macos")))]
mod os {
    use super::ProcessInfo;
    use crate::{Error, ErrorCode};

    pub(super) fn table() -> Result<Vec<ProcessInfo>, Error> {
        Err(Error::new(
            ErrorCode::Unsupported,
            "the process table is read on macOS and Linux only",
        ))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_process_runs_a_program_by_its_file_or_its_own_name() {
        let by_file = ProcessInfo {
            executable: Some(PathBuf::from("/opt/tools/codex")),
            ..ProcessInfo::default()
        };
        assert!(by_file.runs("codex"));
        assert!(!by_file.runs("claude"));
        let by_name = ProcessInfo {
            executable: Some(PathBuf::from("/home/p/.local/share/claude/versions/2.1.0")),
            name: Some("claude".to_owned()),
            ..ProcessInfo::default()
        };
        assert!(by_name.runs("claude"));
    }
}
