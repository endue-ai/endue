//! The tray (ADR 0053), on `tray-icon`: Search endue, Talk to Eris, Open endue and Quit endue keep the
//! app reachable when a shortcut is taken (Talk to Eris summons her as Alt+Enter does, ADR 0121). A
//! click there is the person's own, so it applies without asking, as does "Restart to update
//! (<version>)", which shows while a build is staged (ADR 0054, `update::follow`). Its words are in
//! the desk's language (ADR 0276); a change of it sets the tray a new menu. On Linux the tray lives
//! on a GTK thread of its own (`tray/linux.rs`, ADR 0494), since the shell runs winit's loop and
//! not GTK's.

use desk_boot::report::Channel;
use tray_icon::menu::Menu;
use tray_icon::{Icon, TrayIcon, TrayIconBuilder};

use crate::menu::{Choice, item};
use crate::words::{Language, filled, text};

#[cfg(target_os = "linux")]
mod linux;

/// The tray the shell keeps: the icon itself, or on Linux a handle to the thread that owns it.
#[cfg(not(target_os = "linux"))]
pub type Tray = TrayIcon;
#[cfg(target_os = "linux")]
pub use linux::Tray;

/// The app's icon: the bundles' 32 px PNG (`desktop/desk/shell/icons`).
const ICON: &[u8] = include_bytes!("../icons/32x32.png");

/// How tall macOS draws it in the menu bar, in points.
const MENU_BAR_POINTS: f64 = 18.0;

/// The tray's items in `language`: Search endue, Talk to Eris, Open endue, with a staged build the
/// offer to restart into it, and Quit endue.
pub fn items(language: Language, staged: Option<&str>) -> Vec<(Choice, String)> {
    let say = |name: &str| text(language, &format!("desk.tray.{name}"));
    let mut items = vec![
        (Choice::Search, say("search")),
        (Choice::Eris, say("eris")),
        (Choice::Desk, say("desk")),
    ];
    if let Some(version) = staged {
        let offer = filled(language, "desk.tray.update", &[("version", version)]);
        items.push((Choice::Update, offer));
    }
    items.push((Choice::Quit, say("quit")));
    items
}

/// The tray's menu in `language`; with a staged build it offers to restart into it.
pub fn menu(language: Language, staged: Option<&str>) -> tray_icon::menu::Result<Menu> {
    let menu = Menu::new();
    for (choice, text) in items(language, staged) {
        menu.append(&item(choice, &text))?;
    }
    Ok(menu)
}

/// Show the menu in `language` that offers `staged`, or none.
pub fn offer(tray: &Tray, language: Language, staged: Option<&str>) {
    #[cfg(target_os = "linux")]
    tray.offer(language, staged);
    #[cfg(not(target_os = "linux"))]
    reword(tray, language, staged);
}

/// Set `tray` the menu in `language` that offers `staged`, on the thread that owns it.
fn reword(tray: &TrayIcon, language: Language, staged: Option<&str>) {
    match menu(language, staged) {
        Ok(menu) => tray.set_menu(Some(Box::new(menu))),
        Err(why) => Channel::Shell
            .warn(format!("the tray's menu did not change ({why})"))
            .say(),
    }
}

/// Put the desk in the tray, in `language`, offering `staged`. Call on the event loop's thread once
/// it runs; keep what it returns. The app e2e's desks have none (`DESK_NO_TRAY`): four icons would
/// stand in the person's menu bar, and AppKit once never came back from an update of one there. The
/// motion gate's desk keeps its own, as a person's has one: without it a desk off screen lost half a
/// frame a second (ADR 0208).
pub fn setup(language: Language, staged: Option<&str>) -> Option<Tray> {
    if desk_env::DESK_NO_TRAY.on() {
        return None;
    }
    #[cfg(target_os = "linux")]
    let built = linux::Tray::start(language, staged);
    #[cfg(not(target_os = "linux"))]
    let built = build(language, staged);
    match built {
        Ok(tray) => {
            Channel::Shell
                .info("the tray is set (Search endue, Talk to Eris, Open endue, Quit endue)")
                .say();
            Some(tray)
        }
        Err(why) => {
            Channel::Shell.warn(format!("no tray ({why})")).say();
            None
        }
    }
}

/// The tray icon with its menu in `language`, on the thread that calls.
fn build(language: Language, staged: Option<&str>) -> Result<TrayIcon, String> {
    let menu = menu(language, staged).map_err(|why| why.to_string())?;
    let mut tray = TrayIconBuilder::new()
        .with_id("desk")
        .with_tooltip("endue")
        .with_menu(Box::new(menu));
    if let Some(icon) = icon() {
        tray = tray.with_icon(icon);
    }
    tray.build().map_err(|why| why.to_string())
}

/// The icon as RGBA pixels.
fn icon() -> Option<Icon> {
    let (rgba, width, height) = decode(ICON)?;
    // Pixels per point: without it macOS draws the icon as tall as the menu bar.
    let scale = f64::from(height) / MENU_BAR_POINTS;
    Icon::from_rgba_with_scale(rgba, width, height, scale).ok()
}

/// A PNG as RGBA pixels, its width and height.
fn decode(bytes: &[u8]) -> Option<(Vec<u8>, u32, u32)> {
    let mut decoder = png::Decoder::new(std::io::Cursor::new(bytes));
    decoder.set_transformations(png::Transformations::EXPAND | png::Transformations::ALPHA);
    let mut reader = decoder.read_info().ok()?;
    let mut pixels = vec![0; reader.output_buffer_size()?];
    let frame = reader.next_frame(&mut pixels).ok()?;
    pixels.truncate(frame.buffer_size());
    (frame.color_type == png::ColorType::Rgba).then_some((pixels, frame.width, frame.height))
}

#[cfg(test)]
mod tests {
    use super::{ICON, decode};

    #[test]
    fn the_icon_decodes_to_rgba_pixels() {
        let (pixels, width, height) = decode(ICON).expect("the icon is an RGBA PNG");
        assert_eq!((width, height), (32, 32));
        assert_eq!(pixels.len(), 32 * 32 * 4);
        assert!(pixels.chunks(4).any(|p| p[3] > 0), "something shows");
    }
}
