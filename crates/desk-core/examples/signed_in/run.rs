//! One command run as the person, who signs in to endue for it once.

#[path = "relay.rs"]
pub mod relay;

use std::ffi::OsString;
use std::process::Command;
use std::sync::Arc;
use std::thread;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use desk_core::account::{Account, AccountOptions, Code, NetIdClient, Screen, State};
use desk_core::studio_tokens;

/// What the command holds for a token: the relay puts the person's own in its place.
pub const STAND_IN: &str = "signed-in";
/// How often the person's answer is looked for.
const LOOK: Duration = Duration::from_millis(100);

/// Sign in, run `command` with endue AI reached through the relay, and sign out: the code the command
/// ended with. `say` is told the page to approve on, and how the sign-in goes.
pub fn run(
    options: AccountOptions,
    command: &[OsString],
    say: impl Fn(&str),
) -> Result<i32, String> {
    let (program, args) = command.split_first().ok_or("name the command to run")?;
    let platform = options.platform_url.clone();
    let account = Account::open(options, NetIdClient);
    sign_in(&account, &say)?;
    account.keep_alive();
    let ended = relay::start(&platform, studio_tokens(&account)).and_then(|address| {
        Command::new(program)
            .args(args)
            .env(desk_env::DESK_ENDUE_PLATFORM_URL.name(), address)
            .env(desk_env::DESK_ENDUE_TOKEN.name(), STAND_IN)
            .status()
            .map_err(|e| format!("{} did not start: {e}", program.display()))
    });
    account.sign_out();
    say("Signed out of endue.");
    // A command that a signal ended has no code of its own.
    Ok(ended?.code().unwrap_or(1))
}

fn sign_in(account: &Arc<Account>, say: &impl Fn(&str)) -> Result<(), String> {
    let mut now = account.sign_in(Screen::SignIn);
    if let State::SigningIn(code) = &now.state {
        say(&asked(code));
    }
    while matches!(now.state, State::SigningIn(_)) {
        thread::sleep(LOOK);
        now = account.status();
    }
    if now.state == State::SignedIn {
        say("Signed in to endue.");
        return Ok(());
    }
    let why = now.problem.map_or("the sign-in was stopped", |p| p.text());
    Err(why.to_owned())
}

/// What the person is asked to do.
fn asked(code: &Code) -> String {
    let seconds = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |now| code.expires_at.saturating_sub(now.as_secs()));
    format!(
        "Sign in to endue: open this page within {} minutes and approve the code {}\n{}",
        seconds.div_ceil(60),
        code.user_code,
        code.verification_uri_complete
    )
}
