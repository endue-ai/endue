//! The endue shell on winit and CEF (ADR 0143, Stage 1 of #32): windows holding CEF browsers,
//! the desk's URL schemes, CEF's message pump, the desk booted through desk-boot, the bridge over
//! CEF's process messages (#43), the app scheme (#42) and the shell's services (#45): the tray,
//! the menus, global shortcuts, the file dialog, one desk per data folder, files opened with the
//! desk, the palette, the floating Eris and the computer-use banner; and its own updates (#47). It
//! speaks the desk's language (`language`, `words`, ADR 0276).

// What it reports goes to the log (ADR 0431).
#![cfg_attr(not(test), deny(clippy::print_stderr))]

// Its macros are for the modules after it.
#[macro_use]
mod contained;

pub mod app;
pub mod app_scheme;
pub mod app_windows;
mod cef_input;
pub mod chord_key;
pub mod cli_install;
pub mod client;
pub mod commands;
pub mod composed_key;
pub mod compositor_window;
pub mod computer;
pub mod crashes;
pub mod dialog;
pub mod displays;
pub mod drops;
mod eris_cloud_voice;
pub mod eris_hud;
pub mod eris_overlay;
#[cfg(target_os = "macos")]
mod eris_voice;
pub mod eris_window;
pub mod features;
pub mod float;
pub mod frame_trace;
pub mod guard;
pub mod halt_key;
mod hearing_model;
pub mod host;
pub mod hotkeys;
pub mod instance;
pub mod language;
pub mod locks;
pub mod login;
#[cfg(target_os = "macos")]
pub mod mac;
pub mod main_frame;
pub mod menu;
pub mod menu_keys;
#[cfg(unix)]
pub mod native_host;
#[cfg(not(unix))]
#[path = "native_host/unsupported.rs"]
pub mod native_host;
pub mod open_files;
pub mod os_dnd;
pub mod page_trial;
pub mod palette;
pub mod palette_assets;
pub mod pane;
pub mod paths;
mod pinned_model;
pub mod pipeline;
pub mod probe;
pub mod process_start;
pub mod pump;
pub mod quit;
pub mod real_path;
pub mod release;
pub mod renderer;
#[cfg(test)]
mod reported;
pub mod resident;
pub mod run_event;
pub mod sandbox;
pub mod scheme;
pub mod settings_guide;
pub mod sight;
pub mod stall_restart;
pub mod system_notices;
pub mod tray;
pub mod update;
pub mod web_host;
pub mod window;
pub mod words;
