//! The one line about a value that does not parse.

use std::collections::BTreeSet;
use std::ffi::OsStr;
use std::io::Write as _;
use std::sync::{Mutex, OnceLock, PoisonError};

use crate::{Kind, Var};

static SAY: OnceLock<fn(&str, &str)> = OnceLock::new();
/// The variables a line was said about.
static SAID: Mutex<BTreeSet<&str>> = Mutex::new(BTreeSet::new());

/// Hand `say` each line about a value that does not parse, after its variable's name: where the
/// process's other lines go. The first one given stays. Without one a line goes to stderr.
pub fn say_with(say: fn(&str, &str)) {
    let _ = SAY.set(say);
}

/// `var` is set to `value`, which does not parse. Said once for each variable.
pub(crate) fn unread(var: &Var, value: &OsStr) {
    let first = SAID
        .lock()
        .unwrap_or_else(PoisonError::into_inner)
        .insert(var.name);
    if !first {
        return;
    }
    let wanted = match var.kind {
        Kind::Words => var.words.join(" or "),
        _ => "a number".to_owned(),
    };
    let (name, default) = (var.name, var.default);
    let line = format!("{name} is {value:?}, not {wanted}: its default stands ({default})");
    match SAY.get() {
        Some(say) => say(name, &line),
        None => {
            let _ = writeln!(std::io::stderr(), "{line}");
        }
    }
}
