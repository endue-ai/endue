//! examples/app-native-wgpu: the smallest native app (#59, ADR 0154). The desk starts this
//! program when its window opens or wakes (`app.json`, kind `native`). It reads one setting of its
//! own over the bridge (`settings.get`), says hello, and draws a turning triangle with wgpu into an
//! IOSurface it attaches to its surface, at the desk's pace, while the window is shown. Two parts
//! under the triangle, Colour and Pause, take Tab and hand the focus back to the desk past either
//! end (#128). Before it sleeps it keeps its angle with the desk, which hands it back when it wakes.
//! It exits when the desk closes its connection.

#[cfg_attr(not(target_os = "macos"), allow(dead_code))]
mod parts;
#[cfg_attr(not(target_os = "macos"), allow(dead_code))]
mod scene;
#[cfg_attr(not(target_os = "macos"), allow(dead_code))]
mod shown;

use std::io;
use std::process::ExitCode;

fn main() -> ExitCode {
    match run() {
        Ok(()) => ExitCode::SUCCESS,
        Err(why) => {
            eprintln!("app-native-wgpu: {why}");
            ExitCode::FAILURE
        }
    }
}

#[cfg(target_os = "macos")]
mod mac;

#[cfg(target_os = "macos")]
fn run() -> io::Result<()> {
    mac::run()
}

/// Frames from another process reach the compositor on macOS only, until #61.
#[cfg(not(target_os = "macos"))]
fn run() -> io::Result<()> {
    Err(io::Error::other(
        "native apps draw on macOS only until #61 imports DMA-BUFs and D3D11 handles",
    ))
}
