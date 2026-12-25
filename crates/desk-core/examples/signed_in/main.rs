//! Runs a command that asks endue AI as you: you approve the sign-in once, in your own browser, and
//! it holds for as long as the command runs, which an access token's five minutes would not.
//!
//! ```bash
//! just signed-in just eval-eris endue-ai
//! just signed-in cargo run -p desk-platform --example score_controls
//! ```
//!
//! The command never holds your token. It is given an address on this computer
//! (`DESK_ENDUE_PLATFORM_URL`) and a stand-in for the token (`DESK_ENDUE_TOKEN`), and what it asks
//! there goes on to endue AI with your sign-in (`relay.rs`). Nothing is kept: the sign-in lives in
//! this program's memory and is ended with the command. `DESK_ENDUE_PLATFORM_URL` and
//! `DESK_ENDUE_AUTH_URL` choose the platform, as the desk's own do.

mod run;

use std::ffi::OsString;

use desk_core::account::AccountOptions;

fn main() {
    let command: Vec<OsString> = std::env::args_os().skip(1).collect();
    match run::run(AccountOptions::from_env(), &command, |line| {
        eprintln!("{line}")
    }) {
        Ok(code) => std::process::exit(code),
        Err(why) => {
            eprintln!("signed_in: {why}");
            std::process::exit(1);
        }
    }
}
