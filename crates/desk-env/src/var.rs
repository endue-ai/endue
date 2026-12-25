//! A variable, and how each kind of variable is read.

use std::ffi::{OsStr, OsString};
use std::path::PathBuf;
use std::str::FromStr;

use crate::said::unread;

/// One environment variable.
#[derive(Clone, Copy, Debug)]
pub struct Var {
    pub name: &'static str,
    pub kind: Kind,
    /// The words it may be set to, where its kind is [`Kind::Words`].
    pub words: &'static [&'static str],
    /// What holds while it is unset.
    pub default: &'static str,
    pub who: Who,
    /// What it does, in a sentence.
    pub what: &'static str,
}

/// What a variable may be set to.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Kind {
    Flag,
    Number,
    /// One of a few words.
    Words,
    /// A path, or several as `PATH` has them.
    Path,
    Text,
}

impl Kind {
    pub fn name(self) -> &'static str {
        match self {
            Self::Flag => "flag",
            Self::Number => "number",
            Self::Words => "words",
            Self::Path => "path",
            Self::Text => "text",
        }
    }
}

/// Whom a variable is for.
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord)]
pub enum Who {
    /// A person may set it.
    Person,
    Development,
    /// The tests and the gates.
    Tests,
    /// A build reads it.
    Build,
    /// The desk sets it for a program it starts.
    Child,
    /// The system's, or another program's.
    System,
}

impl Who {
    pub const ALL: [Who; 6] = [
        Self::Person,
        Self::Development,
        Self::Tests,
        Self::Build,
        Self::Child,
        Self::System,
    ];

    pub fn name(self) -> &'static str {
        match self {
            Self::Person => "person",
            Self::Development => "development",
            Self::Tests => "tests",
            Self::Build => "build",
            Self::Child => "child",
            Self::System => "system",
        }
    }
}

impl Var {
    pub(crate) const fn new(
        name: &'static str,
        kind: Kind,
        words: &'static [&'static str],
        default: &'static str,
        who: Who,
        what: &'static str,
    ) -> Var {
        let default = match kind {
            Kind::Flag => "off",
            _ if default.is_empty() => "none",
            _ => default,
        };
        Var {
            name,
            kind,
            words,
            default,
            who,
            what: what.trim_ascii_start(),
        }
    }

    /// What it may be set to, for a person: its kind, or its words.
    pub fn takes(&self) -> String {
        match self.kind {
            Kind::Words => self.words.join(" or "),
            kind => kind.name().to_owned(),
        }
    }

    /// What it is set to now, as it may be shown: a secret as `(set)`.
    pub fn shown(&self) -> Option<String> {
        let value = crate::read(self.name)?;
        Some(self.masked(value.to_string_lossy().into_owned()))
    }

    fn masked(&self, value: String) -> String {
        match self.secret(&value) && !value.is_empty() {
            true => "(set)".to_owned(),
            false => value,
        }
    }

    /// Whether `value` is a secret: the name says so, or the text holds a sign-in, as a proxy's
    /// address does in `http://name:password@host`.
    fn secret(&self, value: &str) -> bool {
        let name = self.name.to_ascii_uppercase();
        let named = ["SECRET", "TOKEN", "KEY", "PASSWORD"];
        let sign_in = value
            .split_once('@')
            .is_some_and(|(before, _)| before.contains(':'));
        named.iter().any(|word| name.contains(word)) || (self.kind == Kind::Text && sign_in)
    }

    /// Say the line about a value that does not parse, if it has one.
    pub fn check(&self) {
        match self.kind {
            Kind::Number => {
                let _ = Number(*self).get::<i64>();
            }
            Kind::Words => {
                let _ = Words(*self).get();
            }
            Kind::Flag | Kind::Path | Kind::Text => {}
        }
    }

    /// What it is set to now, unless that is nothing.
    fn filled(&self) -> Option<OsString> {
        crate::read(self.name).filter(|value| !value.is_empty())
    }
}

macro_rules! kinds {
    ($($(#[doc = $doc:literal])+ $kind:ident)+) => {$(
        $(#[doc = $doc])+
        #[derive(Clone, Copy, Debug)]
        pub struct $kind(pub(crate) Var);

        impl $kind {
            pub const fn name(self) -> &'static str {
                self.0.name
            }

            /// What holds while it is unset, as the table says it.
            pub const fn default(self) -> &'static str {
                self.0.default
            }

            /// What it is set to now, as the system has it.
            pub fn os(self) -> Option<OsString> {
                crate::read(self.0.name)
            }
        }
    )+};
}

kinds! {
    /// A variable that turns something on.
    Flag
    /// A variable that holds a number.
    Number
    /// A variable that holds one of a few words.
    Words
    /// A variable that holds a path, or several as `PATH` does.
    Path
    /// A variable that holds text.
    Text
}

impl Flag {
    /// Whether it is on: it is off while it is unset, empty or `0`.
    pub fn on(self) -> bool {
        on(self.os().as_deref())
    }
}

fn on(value: Option<&OsStr>) -> bool {
    value.is_some_and(|value| !value.is_empty() && value != "0")
}

impl Number {
    /// The number, or none while it is unset or holds no such number.
    pub fn get<T: FromStr>(self) -> Option<T> {
        let value = self.0.filled()?;
        let number = value.to_str().and_then(|text| text.trim().parse().ok());
        if number.is_none() {
            unread(&self.0, &value);
        }
        number
    }
}

impl Words {
    /// The word, or none while it is unset or holds none of them.
    pub fn get(self) -> Option<&'static str> {
        let value = self.0.filled()?;
        let word = self.0.words.iter().copied().find(|word| value == *word);
        if word.is_none() {
            unread(&self.0, &value);
        }
        word
    }
}

impl Path {
    /// The path, while it is set.
    pub fn get(self) -> Option<PathBuf> {
        self.os().map(PathBuf::from)
    }
}

impl Text {
    /// The text, while it is set to one.
    pub fn get(self) -> Option<String> {
        self.os().and_then(|value| value.into_string().ok())
    }
}

#[cfg(test)]
mod tests {
    use std::sync::Mutex;

    use super::*;

    // Variables that Cargo sets for a test: the crate's name, and the last part of its version,
    // which is empty.
    const NAME: &str = "CARGO_PKG_NAME";
    const EMPTY: &str = "CARGO_PKG_VERSION_PRE";
    const UNSET: &str = "CARGO_PKG_NO_SUCH_VARIABLE";

    fn var(name: &'static str, kind: Kind, words: &'static [&'static str]) -> Var {
        Var::new(name, kind, words, "7", Who::Tests, "")
    }

    /// The lines said about `name`.
    fn said(name: &str) -> Vec<String> {
        let lines = LINES.lock().unwrap();
        let of_it = lines.iter().filter(|(said, _)| said == name);
        of_it.map(|(_, line)| line.clone()).collect()
    }

    static LINES: Mutex<Vec<(String, String)>> = Mutex::new(Vec::new());

    fn listen() {
        crate::say_with(|name, line| {
            let line = (name.to_owned(), line.to_owned());
            LINES.lock().unwrap().push(line);
        });
    }

    #[test]
    fn a_flag_is_off_when_it_is_unset_empty_or_0_and_on_otherwise() {
        assert!(!on(None));
        for off in ["", "0"] {
            assert!(!on(Some(OsStr::new(off))), "{off:?}");
        }
        for set in ["1", "yes", "off", " ", "00"] {
            assert!(on(Some(OsStr::new(set))), "{set:?}");
        }
        assert!(Flag(var(NAME, Kind::Flag, &[])).on());
        assert!(!Flag(var(EMPTY, Kind::Flag, &[])).on());
        assert!(!Flag(var(UNSET, Kind::Flag, &[])).on());
    }

    #[test]
    fn a_number_that_does_not_parse_gives_the_default_and_one_line_however_often_it_is_read() {
        listen();
        let name = Number(var(NAME, Kind::Number, &[]));
        for _ in 0..3 {
            assert_eq!(name.get::<u16>().unwrap_or(7), 7);
        }
        let line = format!("{NAME} is \"desk-env\", not a number: its default stands (7)");
        assert_eq!(said(NAME), [line]);
        // The one Cargo sets to a number is read, and one that is empty or unset is no mistake.
        let major = Number(var("CARGO_PKG_VERSION_MAJOR", Kind::Number, &[]));
        assert_eq!(major.get::<u16>(), Some(0));
        for name in [EMPTY, UNSET] {
            assert_eq!(Number(var(name, Kind::Number, &[])).get::<u16>(), None);
            assert!(said(name).is_empty());
        }
    }

    #[test]
    fn text_that_is_none_of_a_variables_words_gives_the_default_and_one_line() {
        listen();
        const DIR: &str = "CARGO_PKG_VERSION";
        let version = Words(var(DIR, Kind::Words, &["on", "off"]));
        for _ in 0..3 {
            assert_eq!(version.get(), None);
        }
        let line = format!("{DIR} is \"0.0.0\", not on or off: its default stands (7)");
        assert_eq!(said(DIR), [line]);
        let known = Words(var(DIR, Kind::Words, &["on", "0.0.0"]));
        assert_eq!(known.get(), Some("0.0.0"));
        assert_eq!(Words(var(UNSET, Kind::Words, &["on"])).get(), None);
    }

    #[test]
    fn a_variable_whose_name_says_secret_token_key_or_password_shows_as_set() {
        let shown = |name, kind, value: &str| var(name, kind, &[]).masked(value.to_owned());
        for name in ["A_SECRET", "ENDUE_BRAIN_TOKEN", "MY_KEY_ID", "db_password"] {
            assert_eq!(shown(name, Kind::Text, "x"), "(set)", "{name}");
            assert_eq!(shown(name, Kind::Path, "x"), "(set)", "{name}");
            assert_eq!(shown(name, Kind::Text, ""), "", "{name}");
        }
        for (name, kind, value) in [
            ("DESK_BRAIN_URL", Kind::Text, "https://a.test/v0"),
            ("PATH", Kind::Path, "/bin:/opt/node@20/bin"),
        ] {
            assert_eq!(shown(name, kind, value), value);
        }
        // A sign-in in an address is a secret too.
        let proxy = "http://name:password@a.test";
        assert_eq!(shown("http_proxy", Kind::Text, proxy), "(set)");

        assert_eq!(var(NAME, Kind::Text, &[]).shown().unwrap(), "desk-env");
        assert_eq!(var(UNSET, Kind::Text, &[]).shown(), None);
    }
}
