//! Whether this program is signed with a certificate Apple issued (ADR 0928). The login Keychain ties
//! each item to a partition: `teamid:` for a program whose certificate Apple issued (Developer ID,
//! Apple Development), shared by every build and update of it; `cdhash:` of that very build for an
//! ad-hoc or self-signed one, so the next build asks for the person's password again, even after
//! "Always Allow".

use security_framework::os::macos::code_signing::{Flags, SecCode, SecRequirement};

/// What every signature made with a certificate Apple issued meets, whatever its team.
const APPLE_ISSUED: &str = "anchor apple generic";
/// `errSecCSUnsigned`: the code carries no signature.
const UNSIGNED: i32 = -67062;
/// `errSecCSReqFailed`: the code's signature does not meet the requirement.
const REQUIREMENT_FAILED: i32 = -67050;

/// Whether the running program is signed with a certificate Apple issued; `None` when macOS cannot
/// say.
pub fn apple_issued() -> Option<bool> {
    let requirement = APPLE_ISSUED.parse::<SecRequirement>().ok()?;
    let code = SecCode::for_self(Flags::NONE).ok()?;
    verdict(
        code.check_validity(Flags::NONE, &requirement)
            .map_err(|err| err.code()),
    )
}

/// Met, unsigned or not met; any other answer says nothing.
fn verdict(checked: Result<(), i32>) -> Option<bool> {
    match checked {
        Ok(()) => Some(true),
        Err(UNSIGNED | REQUIREMENT_FAILED) => Some(false),
        Err(_) => None,
    }
}

#[cfg(test)]
mod tests {
    use std::path::{Path, PathBuf};
    use std::process::Command;

    use core_foundation::url::CFURL;
    use security_framework::os::macos::code_signing::{Flags, SecRequirement, SecStaticCode};

    use super::{APPLE_ISSUED, REQUIREMENT_FAILED, UNSIGNED, apple_issued, verdict};

    /// The same requirement, asked of a program on disk.
    fn apple_issued_at(path: &Path) -> Option<bool> {
        let requirement = APPLE_ISSUED.parse::<SecRequirement>().ok()?;
        let url = CFURL::from_path(path, false)?;
        let code = SecStaticCode::from_path(&url, Flags::NONE).ok()?;
        verdict(
            code.check_validity(Flags::NONE, &requirement)
                .map_err(|err| err.code()),
        )
    }

    /// A folder of this test's own, gone when it ends.
    struct Scratch(PathBuf);

    impl Scratch {
        fn new(name: &str) -> Self {
            let dir =
                std::env::temp_dir().join(format!("desk-signature-{name}-{}", std::process::id()));
            let _ = std::fs::remove_dir_all(&dir);
            std::fs::create_dir_all(&dir).unwrap();
            Self(dir)
        }
    }

    impl Drop for Scratch {
        fn drop(&mut self) {
            let _ = std::fs::remove_dir_all(&self.0);
        }
    }

    fn codesign(args: &[&str], path: &Path) {
        let done = Command::new("/usr/bin/codesign")
            .args(args)
            .arg(path)
            .output()
            .unwrap();
        assert!(
            done.status.success(),
            "{}",
            String::from_utf8_lossy(&done.stderr)
        );
    }

    #[test]
    fn a_test_program_built_here_is_not_signed_by_apple() {
        // Cargo's linker signs it ad hoc on Apple silicon and leaves it unsigned on Intel.
        assert_eq!(apple_issued(), Some(false));
    }

    #[test]
    fn apples_own_program_is_and_the_same_signed_here_or_unsigned_is_not() {
        assert_eq!(apple_issued_at(Path::new("/bin/ls")), Some(true));
        let dir = Scratch::new("ls");
        let copy = dir.0.join("ls");
        std::fs::copy("/bin/ls", &copy).unwrap();
        assert_eq!(
            apple_issued_at(&copy),
            Some(true),
            "a copy keeps its signature"
        );
        codesign(&["--force", "--sign", "-"], &copy);
        assert_eq!(apple_issued_at(&copy), Some(false), "signed ad hoc");
        codesign(&["--remove-signature"], &copy);
        assert_eq!(apple_issued_at(&copy), Some(false), "unsigned");
    }

    #[test]
    fn a_program_that_is_not_there_says_nothing() {
        let dir = Scratch::new("gone");
        assert_eq!(apple_issued_at(&dir.0.join("gone")), None);
    }

    #[test]
    fn only_met_unsigned_and_not_met_are_answers() {
        assert_eq!(verdict(Ok(())), Some(true));
        assert_eq!(verdict(Err(UNSIGNED)), Some(false));
        assert_eq!(verdict(Err(REQUIREMENT_FAILED)), Some(false));
        // errSecCSSignatureInvalid, errSecCSBadResource: a broken bundle is no verdict on its signer.
        assert_eq!(verdict(Err(-67061)), None);
        assert_eq!(verdict(Err(-67054)), None);
    }
}
