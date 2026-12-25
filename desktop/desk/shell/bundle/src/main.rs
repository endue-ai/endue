//! Assembles `target/bundle/endue.app` on macOS from binaries already built
//! (`cargo build -p desk-shell --bins [--release]`): the CEF framework, the helper apps, the app
//! icon (`icons/icon.icns`) and the built shell (`desktop/desk/dist`) in
//! `Contents/Resources/shell`, and a link to the repository's `apps/` in
//! `Contents/Resources/apps`, so the app opened by itself (Finder, `open`) has its built-in
//! apps as a package does. `just dev` runs it.
//! usage: desk-shell-bundle [out-dir] [debug|release]

#![expect(
    clippy::print_stderr,
    reason = "a command that a developer runs in a terminal, and no desk"
)]

#[cfg(target_os = "macos")]
mod assemble;
#[cfg(target_os = "macos")]
mod layout;
#[cfg(target_os = "macos")]
mod publish;

#[cfg(target_os = "macos")]
fn main() -> std::process::ExitCode {
    match assemble::assemble() {
        Ok(app) => {
            println!("{}", app.display());
            std::process::ExitCode::SUCCESS
        }
        Err(why) => {
            eprintln!("desk-shell-bundle: {why}");
            std::process::ExitCode::FAILURE
        }
    }
}

#[cfg(not(target_os = "macos"))]
fn main() {
    eprintln!("desk-shell-bundle: macOS only; on Linux and Windows run target/debug/endue-desk");
}
