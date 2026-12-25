//! The Windows computer: UI Automation for the interface tree and its actions, SendInput for input,
//! GDI for screenshots, the monitor and window lists from user32, process tokens for integrity
//! levels, and the shell for launching (ADR 0490).
//!
//! Points are physical pixels of the virtual screen: every call runs with its thread per-monitor
//! DPI aware, so UI Automation, SendInput and GDI agree on them, and `Display::scale` is 1.
//! Windows asks for no grant for any of this, so `permissions` reports both granted. What it does
//! refuse is driving a process above the desk's integrity level (an app run as administrator):
//! input, actions and reads aimed at one answer `permission_denied` saying so.
//!
//! The pure parts (key codes, roles and actions, integrity levels, coordinates and pixels, launch
//! names) build and test on every OS; the rest is Windows only, and the one place on Windows
//! allowed `unsafe` (the workspace denies it everywhere else). Each block calls one function with
//! the arguments its documentation asks for; nothing unsafe leaves the module.
// The pure parts are only called by the driver, which builds on Windows alone.
#![cfg_attr(not(windows), allow(dead_code))]

mod coords;
mod integrity;
mod keymap;
mod launch;
mod roles;

#[cfg(windows)]
mod apps;
#[cfg(windows)]
mod capture;
#[cfg(windows)]
mod driver;
#[cfg(windows)]
mod events;
#[cfg(windows)]
mod process;
#[cfg(windows)]
mod screen;
#[cfg(windows)]
mod session;
#[cfg(windows)]
mod uia;
#[cfg(windows)]
mod uia_act;

#[cfg(windows)]
pub(crate) use driver::Windows;
