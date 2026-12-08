//! The shell's locks that are taken while another is held, in the order they may be (#925). The page
//! `docs/shell-locks.md` says what each guards and how to add one.

#[cfg(test)]
#[path = "locks_tests.rs"]
mod tests;

/// The ranks, lowest first.
#[cfg(test)]
const RANKS: &[(u16, &str)] = &[];
