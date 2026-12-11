//! Desktop entries (the freedesktop Desktop Entry spec): what `Launch::BundleId` names on Linux is
//! a desktop file id such as `org.gnome.TextEditor`, found in the XDG data folders, and its `Exec`
//! line is split into a program and its arguments, so nothing runs through a shell. Pure but for
//! reading the files.

use std::fs;
use std::path::{Path, PathBuf};

use crate::{Error, invalid, not_found};

/// What a launch needs of one entry.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub(crate) struct Entry {
    pub name: Option<String>,
    pub exec: Option<String>,
    /// It runs in a terminal, which the desk does not open for it.
    pub terminal: bool,
}

/// The XDG data folders, most important first: `$XDG_DATA_HOME` (else `~/.local/share`), then
/// `$XDG_DATA_DIRS` (else `/usr/local/share:/usr/share`).
pub(crate) fn data_dirs() -> Vec<PathBuf> {
    let home = desk_env::XDG_DATA_HOME
        .get()
        .filter(|p| p.is_absolute())
        .or_else(|| desk_env::HOME.get().map(|home| home.join(".local/share")));
    let shared = desk_env::named("XDG_DATA_DIRS")
        .and_then(|value| value.into_string().ok())
        .filter(|value| !value.trim().is_empty())
        .unwrap_or_else(|| "/usr/local/share:/usr/share".to_owned());
    home.into_iter()
        .chain(shared.split(':').map(PathBuf::from))
        .filter(|p| p.is_absolute())
        .collect()
}

/// The entry file of `id` (with or without `.desktop`) in the first of `dirs` that has it.
pub(crate) fn find(id: &str, dirs: &[PathBuf]) -> Result<PathBuf, Error> {
    let id = id.strip_suffix(".desktop").unwrap_or(id);
    let file = format!("{id}.desktop");
    dirs.iter()
        .map(|dir| dir.join("applications").join(&file))
        .find(|path| path.is_file())
        .ok_or_else(|| {
            not_found(format!(
                "no app is installed as {id:?}: there is no {file} in the applications folders; \
                 name an installed app by its desktop file id, such as org.gnome.TextEditor"
            ))
        })
}

/// The `[Desktop Entry]` group of an entry file.
pub(crate) fn read(path: &Path) -> Result<Entry, Error> {
    let text = fs::read_to_string(path)
        .map_err(|e| not_found(format!("reading {}: {e}", path.display())))?;
    Ok(parse(&text))
}

pub(crate) fn parse(text: &str) -> Entry {
    let mut entry = Entry::default();
    let mut in_group = false;
    for line in text.lines().map(str::trim) {
        if line.starts_with('[') {
            in_group = line == "[Desktop Entry]";
            continue;
        }
        let Some((key, value)) = line.split_once('=').filter(|_| in_group) else {
            continue;
        };
        let value = unescape(value.trim());
        match key.trim() {
            "Name" => entry.name = Some(value),
            "Exec" => entry.exec = Some(value),
            "Terminal" => entry.terminal = value == "true",
            _ => {}
        }
    }
    entry
}

/// A string value's escapes: `\s`, `\n`, `\t`, `\r` and `\\`.
fn unescape(value: &str) -> String {
    let mut out = String::with_capacity(value.len());
    let mut chars = value.chars();
    while let Some(c) = chars.next() {
        if c != '\\' {
            out.push(c);
            continue;
        }
        match chars.next() {
            Some('s') => out.push(' '),
            Some('n') => out.push('\n'),
            Some('t') => out.push('\t'),
            Some('r') => out.push('\r'),
            Some(other) => out.push(other),
            None => out.push('\\'),
        }
    }
    out
}

/// An `Exec` value as a program and its arguments: split on spaces outside double quotes, with
/// `\"`, `` \` ``, `\$` and `\\` inside them; field codes (`%f`, `%U`, …) dropped, since nothing
/// is opened with the app, and `%%` kept as `%`.
pub(crate) fn command(exec: &str) -> Result<Vec<String>, Error> {
    let bad = |why: &str| invalid(format!("the entry's Exec line {exec:?} {why}"));
    let mut args: Vec<String> = Vec::new();
    let mut current = String::new();
    let mut started = false;
    let mut quoted = false;
    let mut chars = exec.chars().peekable();
    while let Some(c) = chars.next() {
        match c {
            '"' => {
                quoted = !quoted;
                started = true;
            }
            '\\' if quoted => match chars.next() {
                Some(e @ ('"' | '`' | '$' | '\\')) => current.push(e),
                _ => return Err(bad("has a stray backslash")),
            },
            ' ' | '\t' if !quoted => {
                if started {
                    args.push(std::mem::take(&mut current));
                    started = false;
                }
            }
            '%' if !quoted => match chars.next() {
                Some('%') => {
                    current.push('%');
                    started = true;
                }
                Some(
                    'f' | 'F' | 'u' | 'U' | 'i' | 'c' | 'k' | 'd' | 'D' | 'n' | 'N' | 'v' | 'm',
                ) => {}
                _ => return Err(bad("has an unknown field code")),
            },
            c => {
                current.push(c);
                started = true;
            }
        }
    }
    if quoted {
        return Err(bad("leaves a quote open"));
    }
    if started {
        args.push(current);
    }
    if args.is_empty() {
        return Err(bad("names no program"));
    }
    Ok(args)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_launch_finds_a_desktop_entry() {
        let root = std::env::temp_dir().join(format!("desk-computer-apps-{}", std::process::id()));
        let (first, second) = (root.join("home"), root.join("usr"));
        fs::create_dir_all(first.join("applications")).unwrap();
        fs::create_dir_all(second.join("applications")).unwrap();
        fs::write(
            second.join("applications/org.example.Edit.desktop"),
            "[Desktop Entry]\nName=Edit\nExec=edit --new-window %U\nNoDisplay=true\n\
             [Desktop Action new]\nExec=edit --other\n",
        )
        .unwrap();
        let dirs = [first.clone(), second.clone()];
        let path = find("org.example.Edit", &dirs).unwrap();
        assert_eq!(path, second.join("applications/org.example.Edit.desktop"));
        assert_eq!(find("org.example.Edit.desktop", &dirs).unwrap(), path);
        let entry = read(&path).unwrap();
        assert_eq!(entry.name.as_deref(), Some("Edit"));
        assert_eq!(
            command(entry.exec.as_deref().unwrap()).unwrap(),
            ["edit", "--new-window"]
        );
        let missing = find("org.example.Gone", &dirs).unwrap_err();
        assert_eq!(missing.code, desk_sys::ErrorCode::NotFound);
        assert!(
            missing.message.contains("desktop file id"),
            "{}",
            missing.message
        );
        let _ = fs::remove_dir_all(&root);

        assert_eq!(
            command(r#""/opt/My App/run" --title "say \"hi\"" 100%% %f"#).unwrap(),
            ["/opt/My App/run", "--title", "say \"hi\"", "100%"]
        );
        assert_eq!(command("  a   b ").unwrap(), ["a", "b"]);
        assert_eq!(command(r#"a """#).unwrap(), ["a", ""]);
        assert!(command("%U").is_err());
        assert!(command(r#"a "b"#).is_err());
        assert!(command("a %z").is_err());
        assert_eq!(
            parse("Exec=a\\sb").exec,
            None,
            "only the Desktop Entry group"
        );
        assert_eq!(
            parse("[Desktop Entry]\nExec=a\\sb\nTerminal=true")
                .exec
                .as_deref(),
            Some("a b")
        );
    }
}
