//! `desk app list --lock`: `~/.desk/apps.lock` as it is (ADR 0079), read from disk, so no desk
//! needs to run; `--json` prints the parsed document. `desk app sync` reads the same file.

use std::path::PathBuf;
use std::process::ExitCode;

use desk_bridge::AppsLock;

/// The lock file of this HOME.
pub fn path() -> Option<PathBuf> {
    std::env::var_os("HOME")
        .or_else(|| std::env::var_os("USERPROFILE"))
        .map(|home| PathBuf::from(home).join(".desk/apps.lock"))
}

/// The lock's text and its parsed document, or why there is none to read.
pub fn read() -> Result<(String, AppsLock), String> {
    let path = path().ok_or("no HOME to find ~/.desk/apps.lock in")?;
    let text = desk_core::app_upgrade::read_lock(&path, desk_ipc::data_dir().as_deref())
        .map_err(|e| format!("no apps.lock at {}: {e}", path.display()))?;
    let lock = desk_core::lock::parse(&text).map_err(|why| format!("{}: {why}", path.display()))?;
    Ok((text, lock))
}

pub fn list(json: bool) -> ExitCode {
    match read() {
        Ok((text, lock)) => {
            if json {
                println!("{}", serde_json::to_string(&lock).unwrap_or_default());
            } else {
                print!("{text}");
            }
            ExitCode::SUCCESS
        }
        Err(why) => {
            eprintln!("{}: {why}", crate::name());
            ExitCode::from(1)
        }
    }
}
