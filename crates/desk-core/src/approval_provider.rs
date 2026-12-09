//! The one process a Terminal command invocation may start using its approval.

use desk_bridge::{CommandInfo, Permission, ProcSpawnParams};
use serde_json::{Map, Value};

use crate::handler::Core;

pub(crate) const TERMINAL_RUN: &str = "endue.terminal.run";
pub(crate) const TERMINAL: &str = "endue.terminal";
pub(crate) const DOCKER: &str = "endue.docker";
pub(crate) const DOCKER_STUDIO: &str = "endue.docker-studio";
/// The shells the Terminal runs as its own, as its manifest declares them (`apps/terminal/ui/shell.js`).
const SHELLS: [&str; 7] = ["zsh", "bash", "fish", "sh", "pwsh", "powershell", "cmd"];

/// Why the Terminal would refuse this `endue.terminal.run`, in its own words, so the desk refuses
/// it before the person is asked: a command that is not one program, or a shell with arguments,
/// which would run anything under the shell's grant (`apps/terminal/ui/commands.js`).
pub(crate) fn terminal_refusal(args: Option<&Map<String, Value>>) -> Option<String> {
    let command = args
        .and_then(|args| args.get("command"))
        .and_then(Value::as_str)
        .filter(|command| !command.is_empty() && !command.chars().any(char::is_whitespace));
    let Some(command) = command else {
        return Some("Say which program to run: a name or a path, without arguments.".to_owned());
    };
    let argv = args
        .and_then(|args| args.get("args"))
        .and_then(Value::as_array);
    if argv.is_none_or(Vec::is_empty) {
        return None;
    }
    let name = command.rsplit(['/', '\\']).next().unwrap_or(command);
    let name = match name.len().checked_sub(4) {
        Some(cut) if name.is_char_boundary(cut) && name[cut..].eq_ignore_ascii_case(".exe") => {
            &name[..cut]
        }
        _ => name,
    };
    let shell = SHELLS.iter().any(|s| s.eq_ignore_ascii_case(name));
    shell.then(|| {
        format!("{name} is a shell: run the program itself, so the person is asked about it.")
    })
}

pub(crate) struct ProviderApproval {
    program: String,
    args: Vec<String>,
    cwd: Option<String>,
    used: bool,
}

impl ProviderApproval {
    fn terminal(args: &Map<String, Value>) -> Option<Self> {
        let program = args.get("command")?.as_str()?.to_owned();
        let argv = match args.get("args") {
            Some(items) => serde_json::from_value(items.clone()).ok()?,
            None => Vec::new(),
        };
        let cwd = args
            .get("cwd")
            .and_then(Value::as_str)
            .filter(|cwd| !cwd.is_empty())
            .map(str::to_owned);
        Some(Self {
            program,
            args: argv,
            cwd,
            used: false,
        })
    }

    pub(crate) fn covers(&self, permission: &Permission) -> bool {
        !self.used
            && matches!(permission,
            Permission::ProcSpawn(scope) if scope.pty == Some(true) && scope.commands == [self.program.as_str()])
    }

    pub(crate) fn use_spawn(&mut self, scope: &Permission, params: &ProcSpawnParams) -> bool {
        if !self.covers(scope)
            || params.command != self.program
            || params.args.as_deref().unwrap_or_default() != self.args
            || params.pty.is_none()
            || self
                .cwd
                .as_ref()
                .is_some_and(|cwd| params.cwd.as_ref() != Some(cwd))
        {
            return false;
        }
        self.used = true;
        true
    }
}

impl Core {
    pub(crate) fn provider_approval(
        &self,
        caller: &str,
        reviewed: bool,
        info: &CommandInfo,
        args: Option<&Map<String, Value>>,
    ) -> Option<ProviderApproval> {
        if info.id != TERMINAL_RUN || !self.trusted_builtin(&info.provider, TERMINAL) {
            return None;
        }
        let args = args?;
        let approval = ProviderApproval::terminal(args)?;
        let docker_shell = args.get("dockerShell").and_then(Value::as_bool) == Some(true)
            && (self.trusted_builtin(caller, DOCKER)
                || self.trusted_builtin(caller, DOCKER_STUDIO))
            && approval.is_docker_shell();
        (reviewed || docker_shell).then_some(approval)
    }
}

impl ProviderApproval {
    fn is_docker_shell(&self) -> bool {
        if self.program != "docker" || self.cwd.is_some() {
            return false;
        }
        let argv: Vec<&str> = self.args.iter().map(String::as_str).collect();
        let argv = match argv.as_slice() {
            ["--context", context, rest @ ..] if docker_name(context, b"_.+-") => rest,
            plain => plain,
        };
        match argv {
            ["exec", "-it", "--", container, shell]
            | ["exec", "--interactive", "--tty", "--", container, shell] => {
                docker_name(container, b"_.-")
                    && !shell.is_empty()
                    && !shell.starts_with('-')
                    && shell.len() <= 4096
                    && shell
                        .bytes()
                        .all(|b| b.is_ascii_alphanumeric() || b"_./-:\\".contains(&b))
            }
            _ => false,
        }
    }
}

fn docker_name(name: &str, extra: &[u8]) -> bool {
    name.len() <= 255
        && name
            .as_bytes()
            .first()
            .is_some_and(u8::is_ascii_alphanumeric)
        && name
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || extra.contains(&b))
}

#[cfg(test)]
mod tests {
    use super::{SHELLS, terminal_refusal};
    use serde_json::{Value, json};

    #[test]
    fn the_shells_are_the_ones_the_terminal_declares() {
        let path = concat!(env!("CARGO_MANIFEST_DIR"), "/../../apps/terminal/app.json");
        let manifest: Value =
            serde_json::from_str(&std::fs::read_to_string(path).unwrap()).unwrap();
        assert_eq!(manifest["permissions"][0]["permission"], "proc:spawn");
        assert_eq!(manifest["permissions"][0]["commands"], json!(SHELLS));
    }

    #[test]
    fn a_program_or_a_shell_on_its_own_runs() {
        for args in [
            json!({ "command": "git", "args": ["status"] }),
            json!({ "command": "/bin/zsh" }),
            json!({ "command": "bash", "args": [] }),
            json!({ "command": "shellcheck", "args": ["a.sh"] }),
            json!({ "command": "sh.exe.bak", "args": ["x"] }),
        ] {
            assert_eq!(terminal_refusal(args.as_object()), None, "{args}");
        }
        let refused =
            terminal_refusal(json!({ "command": "Bash.exe", "args": ["-c", "x"] }).as_object());
        assert_eq!(
            refused.as_deref(),
            Some("Bash is a shell: run the program itself, so the person is asked about it.")
        );
    }
}
