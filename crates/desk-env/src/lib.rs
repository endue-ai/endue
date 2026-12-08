//! Every environment variable the desk reads, in one table, read through accessors of its kind.
//!
//! A variable is a constant with its own name (`desk_env::DESK_SAFE.on()`), so one that is not in
//! the table does not compile. The code that ships reads none past it: `just check` refuses
//! `std::env::var` and its like (`clippy.toml`). `docs/environment.md` is the table as a page, and
//! `desk env` prints it with what each variable is set to.

mod page;
mod said;
mod table;
mod var;

pub use page::page;
pub use said::say_with;
pub use table::*;
pub use var::{Flag, Kind, Number, Path, Text, Var, Who, Words};

use std::ffi::OsString;

/// The variable `name`, which only the running program knows: an app's or an MCP server's. One that
/// begins as the desk's own do is read only if the table has it.
pub fn named(name: &str) -> Option<OsString> {
    readable(name).then(|| read(name)).flatten()
}

fn readable(name: &str) -> bool {
    let ours = name.starts_with("DESK_") || name.starts_with("ENDUE_");
    !ours || table().any(|var| var.name == name)
}

#[expect(
    clippy::disallowed_methods,
    reason = "the one place the environment is read"
)]
fn read(name: &str) -> Option<OsString> {
    std::env::var_os(name)
}

#[cfg(test)]
mod tests {
    use super::{named, readable};

    #[test]
    fn a_name_known_at_run_time_is_not_one_of_the_desks_that_the_table_lacks() {
        assert!(readable("DESK_SAFE") && readable("ENDUE_BRAIN_URL"));
        assert!(!readable("DESK_SAFER") && !readable("ENDUE_"));
        assert!(readable("GITHUB_TOKEN"));
        // Cargo sets it for a test.
        assert_eq!(named("CARGO_PKG_NAME"), Some("desk-env".into()));
    }
}
