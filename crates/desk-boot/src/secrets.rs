//! Where the desk keeps its secrets: the endue ID session, the connectors' key, database passwords,
//! local MCP servers' secrets and the keys of Eris's brains (ADR 0239, 0730, 0928).

use std::path::Path;
use std::sync::Arc;

use desk_core::account::Keychain;

use crate::report::Channel;

/// The keychain this build keeps its secrets in: the OS keychain, or keychain.json in `data` for a
/// build macOS would ask the person's password of after every rebuild. `None`, with a line in the
/// log, when the OS has no keychain that answers: the secrets then stay in their private files.
pub fn keychain(data: &Path) -> Option<Arc<dyn Keychain>> {
    let debug = cfg!(debug_assertions);
    if keeps_file(
        debug,
        desk_env::DESK_KEYCHAIN.get(),
        desk_sys::keychain::lasting,
    ) {
        let file = desk_sys::keychain::file::FileKeychain::new(data.join("keychain.json"));
        return Some(Arc::new(file));
    }
    match desk_sys::keychain::os(desk_sys::keychain::SERVICE) {
        Ok(keychain) => Some(Arc::new(keychain)),
        Err(err) => {
            let said = "the account's session stays in account.json";
            Channel::Boot
                .warn(format!("no OS keychain ({err}); {said}"))
                .say();
            None
        }
    }
}

/// Whether a build keeps its secrets in keychain.json. A release whose access the OS keychain keeps
/// across its updates (`lasting`: on macOS, signed with a certificate Apple issued) uses the OS
/// keychain and never reads `DESK_KEYCHAIN`. Any other build, a development build or a release
/// built and signed on this computer, keeps the file unless `DESK_KEYCHAIN` is `os`.
fn keeps_file(debug: bool, asked: Option<&str>, lasting: impl FnOnce() -> bool) -> bool {
    if !debug && lasting() {
        return false;
    }
    asked != Some("os")
}

#[cfg(test)]
mod tests {
    use super::keeps_file;

    fn never() -> bool {
        panic!("a development build does not ask how it is signed")
    }

    #[test]
    fn a_development_build_keeps_the_file_unless_asked_for_the_os_keychain() {
        assert!(keeps_file(true, Some("file"), never));
        assert!(keeps_file(true, None, never));
        assert!(!keeps_file(true, Some("os"), never));
    }

    #[test]
    fn a_release_the_keychain_keeps_uses_it_whatever_the_variable_says() {
        for asked in [None, Some("file"), Some("os")] {
            assert!(!keeps_file(false, asked, || true), "{asked:?}");
        }
    }

    #[test]
    fn a_release_built_and_signed_here_keeps_the_file_unless_asked() {
        assert!(keeps_file(false, Some("file"), || false));
        assert!(keeps_file(false, None, || false));
        assert!(!keeps_file(false, Some("os"), || false));
    }

    #[test]
    fn a_release_asks_how_it_is_signed_once() {
        let mut asked = 0;
        keeps_file(false, None, || {
            asked += 1;
            false
        });
        assert_eq!(asked, 1);
    }
}
