//! `cli_install`: put the endue command this package carries on PATH, when the person asks for it
//! from the palette (`desk.cli.install`, ADR 0446). The packaged activator does the work, as it
//! does for the disk image's installer and the CLI-only one: on macOS and Linux `cli/activate
//! --profile` links endue and desk into `~/.local/bin` and names that folder in the shell's startup
//! file when PATH lacks it; on Windows `cli/activate.ps1 -Persist` adds the folder to the person's
//! PATH. A name another program owns stays as it is, and the answer says why.

use std::path::Path;
use std::process::Command;

use serde_json::{Value, json};

/// Run the activator of the package around the running executable.
pub fn answer() -> Result<Value, String> {
    let exe = std::env::current_exe()
        .map_err(|why| format!("endue cannot tell where it is installed: {why}"))?;
    let cli = crate::paths::resource(&exe, "cli")
        .filter(|dir| dir.is_dir())
        .ok_or("This build of endue carries no endue command. Install endue from its download to get one.")?;
    run(activator(&cli))
}

/// The packaged activator of `cli`, asked to keep the folder on PATH.
fn activator(cli: &Path) -> Command {
    if cfg!(windows) {
        let mut command = Command::new("powershell.exe");
        command
            .args([
                "-NoProfile",
                "-NonInteractive",
                "-ExecutionPolicy",
                "Bypass",
                "-File",
            ])
            .arg(cli.join("activate.ps1"))
            .arg("-Persist");
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            // No console window flashes up over the desk.
            command.creation_flags(0x0800_0000);
        }
        command
    } else {
        let mut command = Command::new("/bin/sh");
        command.arg(cli.join("activate")).arg("--profile");
        command
    }
}

/// What the activator said: its lines on success, else why it stopped.
fn run(mut command: Command) -> Result<Value, String> {
    let output = command
        .output()
        .map_err(|why| format!("The endue command's activator did not start: {why}"))?;
    let said = |bytes: &[u8]| String::from_utf8_lossy(bytes).trim().to_owned();
    if output.status.success() {
        return Ok(json!({ "message": said(&output.stdout) }));
    }
    let why = said(&output.stderr);
    Err(if why.is_empty() {
        said(&output.stdout)
    } else {
        why
    })
}

#[cfg(all(test, unix))]
mod tests {
    use super::{activator, run};
    use std::fs;
    use std::os::unix::fs::PermissionsExt;
    use std::path::{Path, PathBuf};

    const ACTIVATE: &str = include_str!("../packager/cli/activate");

    /// A home folder of its own, removed when the test ends.
    struct Home(PathBuf);
    impl Home {
        fn new(name: &str) -> Self {
            let dir =
                std::env::temp_dir().join(format!("desk-shell-cli-{name}-{}", std::process::id()));
            let _ = fs::remove_dir_all(&dir);
            fs::create_dir_all(&dir).unwrap();
            Self(dir.canonicalize().unwrap())
        }
        fn path(&self) -> &Path {
            &self.0
        }
    }
    impl Drop for Home {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    fn cli(dir: &Path) {
        fs::create_dir_all(dir).unwrap();
        for name in ["endue", "desk"] {
            fs::write(dir.join(name), "#!/bin/sh\n").unwrap();
            fs::set_permissions(dir.join(name), fs::Permissions::from_mode(0o755)).unwrap();
        }
        fs::write(dir.join("activate"), ACTIVATE).unwrap();
    }

    #[test]
    fn links_the_packaged_command_and_names_its_folder_once() {
        let home = Home::new("links");
        let folder = home.path().join("endue.app/cli");
        cli(&folder);
        let activate = || {
            let mut command = activator(&folder);
            command
                .env_clear()
                .env("HOME", home.path())
                .env("SHELL", "/bin/zsh")
                .env("PATH", "/usr/bin:/bin");
            run(command)
        };
        let said = activate().unwrap();
        assert!(
            said["message"].as_str().unwrap().contains(".zshenv"),
            "{said}"
        );
        let link = home.path().join(".local/bin/endue");
        assert_eq!(
            fs::read_link(&link).unwrap(),
            folder.canonicalize().unwrap().join("endue")
        );
        let zshenv = fs::read_to_string(home.path().join(".zshenv")).unwrap();
        activate().unwrap();
        assert_eq!(
            fs::read_to_string(home.path().join(".zshenv")).unwrap(),
            zshenv
        );
    }

    #[test]
    fn says_why_when_another_program_has_the_name() {
        let home = Home::new("refuses");
        let folder = home.path().join("cli");
        cli(&folder);
        let bin = home.path().join(".local/bin");
        fs::create_dir_all(&bin).unwrap();
        fs::write(bin.join("endue"), "another program").unwrap();
        let mut command = activator(&folder);
        command
            .env_clear()
            .env("HOME", home.path())
            .env("PATH", "/usr/bin:/bin");
        let why = run(command).unwrap_err();
        assert!(why.contains("already exists"), "{why}");
        assert_eq!(
            fs::read_to_string(bin.join("endue")).unwrap(),
            "another program"
        );
    }
}
