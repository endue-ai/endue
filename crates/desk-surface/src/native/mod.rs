//! A native app's transport (`specs/surface/v0/native.md`, #59, ADR 0154), for both sides: the
//! desk's native host and the app's own process. Each message is one JSON line on the surface
//! connection (`lines`); on macOS the Mach send right of an IOSurface travels in a Mach message to
//! the desk's port just before the line that names it (`mach`). The app's side is `app`: it
//! connects from its environment, hears the desk's messages (answering its pings by itself), and
//! sends frames, its title and page messages, and hands the focus back past its ends; `bridge`
//! calls the bridge on the other connection. `focus` is an app's own focus order, which Tab and
//! Shift+Tab move through and leave (#128). `iosurface` (feature `native-wgpu`, macOS) is a frame an
//! app renders into with wgpu.

pub mod focus;
pub mod lines;

#[cfg(target_os = "macos")]
pub mod mach;

#[cfg(unix)]
pub mod app;
#[cfg(unix)]
pub mod bridge;

#[cfg(all(target_os = "macos", feature = "native-wgpu"))]
pub mod iosurface;
