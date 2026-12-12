//! What a launch names on Windows. `Launch::BundleId` names a program by its file name,
//! `notepad.exe` or `notepad`, which the shell finds through App Paths and PATH, and which apps
//! report as their `bundle_id`. Anything else is refused before the shell sees it: the shell would
//! open a document (`notes.txt`) with its default app, which a launch must never do. Nor does a
//! launch start a command shell or script host (`apps::SHELLS`, ADR 0694): one runs as the person
//! whatever it is told.

use crate::apps::{Launch, shell_program};
use crate::{Error, ErrorCode, invalid};

/// The executable file name `launch` names.
pub(crate) fn executable(launch: &Launch) -> Result<String, Error> {
    match launch {
        Launch::BundleId(id) => {
            let id = id.trim();
            let lower = id.to_ascii_lowercase();
            let ok = !id.is_empty()
                && id.len() <= 255
                && id
                    .chars()
                    .all(|c| c.is_ascii_alphanumeric() || c == '.' || c == '-' || c == '_');
            if !ok {
                return Err(invalid(format!("{id:?} is not a program's file name")));
            }
            if shell_program(id).is_some() {
                return Err(Error::new(
                    ErrorCode::PermissionDenied,
                    format!(
                        "{id} is a command shell or script host: computer use does not start one"
                    ),
                ));
            }
            match lower.strip_suffix(".exe") {
                Some(stem) if !stem.is_empty() && !stem.ends_with('.') => Ok(id.to_owned()),
                Some(_) => Err(invalid(format!("{id:?} is not a program's file name"))),
                None if id.contains('.') => Err(invalid(format!(
                    "{id:?} is not a program on Windows; name its file, such as notepad.exe"
                ))),
                None => Ok(format!("{id}.exe")),
            }
        }
        Launch::Path(path) => Err(invalid(format!(
            "{path:?}: on Windows a launch names a program's file, such as notepad.exe"
        ))),
    }
}

/// Whether an app's `bundle_id` (its executable's file name) is `executable`, case aside.
pub(crate) fn same_program(bundle_id: Option<&str>, executable: &str) -> bool {
    bundle_id.is_some_and(|id| id.eq_ignore_ascii_case(executable))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn named(id: &str) -> Result<String, Error> {
        executable(&Launch::BundleId(id.to_owned()))
    }

    #[test]
    fn a_launch_names_an_executable() {
        assert_eq!(named("notepad").unwrap(), "notepad.exe");
        assert_eq!(named("notepad.exe").unwrap(), "notepad.exe");
        assert_eq!(named("Code.EXE").unwrap(), "Code.EXE");
        assert_eq!(named("7zFM").unwrap(), "7zFM.exe");
        assert_eq!(named("wt").unwrap(), "wt.exe");
        for refused in [
            "notes.txt",
            "report.docx",
            "com.apple.TextEdit",
            "ai.endue.desktop",
            ".exe",
            "a..exe",
            "",
            "C:\\Windows\\notepad.exe",
            "https://example.com",
            "calc.exe /c",
        ] {
            let error = named(refused).unwrap_err();
            assert_eq!(error.code, ErrorCode::InvalidParams, "{refused:?}");
        }
        for shell in [
            "cmd",
            "cmd.exe",
            "PowerShell.exe",
            "pwsh",
            "wscript",
            "mshta.exe",
        ] {
            let error = named(shell).unwrap_err();
            assert_eq!(error.code, ErrorCode::PermissionDenied, "{shell:?}");
        }
        let path = executable(&Launch::Path("/Applications/TextEdit.app".into())).unwrap_err();
        assert_eq!(path.code, ErrorCode::InvalidParams);
        assert!(path.message.contains("notepad.exe"), "{}", path.message);
    }

    #[test]
    fn running_programs_match_without_case() {
        assert!(same_program(Some("Notepad.exe"), "notepad.exe"));
        assert!(!same_program(Some("notepad++.exe"), "notepad.exe"));
        assert!(!same_program(None, "notepad.exe"));
    }
}
