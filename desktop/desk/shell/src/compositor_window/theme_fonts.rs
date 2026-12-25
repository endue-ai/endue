//! The fonts of the theme in force, for the text the compositor draws (#910, ADR 0428). The theme's
//! manifest lists them, as it does for the pages. They are read and decoded on a thread of their
//! own, which makes a set of the machine's fonts with them in it. The event loop's thread then puts
//! it in place of the one in use, unless the theme has changed again. A font that cannot be read is
//! told once and left out, so its text stays in the fonts behind it.

use std::io;
use std::sync::{Arc, Mutex, PoisonError};

use desk_boot::report::Channel;
use desk_bridge::{AppInfo, ThemeFont as Listed, ThemeFontStyle};
use desk_compositor::{Fonts, ThemeFont};
use desk_core::TokenTable;

use super::CompositorWindow;

/// The fonts a theme brings, and the app whose files they are: none of either where it brings none.
#[derive(Clone, Debug, Default, PartialEq)]
struct Brought {
    app: String,
    /// The app's, which moves when its files change.
    revision: u64,
    fonts: Vec<Listed>,
}

impl Brought {
    /// Those of `theme`, one of `apps`.
    fn of(theme: &str, apps: Vec<AppInfo>) -> Brought {
        let app = apps.into_iter().find(|app| *app.id == *theme);
        let brought = app.and_then(|app| {
            let fonts = app.manifest?.theme?.r#type?.fonts?;
            (!fonts.is_empty()).then(|| Brought {
                app: theme.to_owned(),
                revision: app.revision,
                fonts,
            })
        });
        brought.unwrap_or_default()
    }

    /// Each of them that can be read, from `file`.
    fn read(&self, file: impl Fn(&str) -> io::Result<Vec<u8>>) -> Vec<ThemeFont> {
        let read = |font: &Listed| {
            let woff2 = file(&font.src).map_err(|e| e.to_string())?;
            let (weights, italic) = style(font);
            ThemeFont::read(&font.family, weights, italic, &woff2)
        };
        let told = |font: &Listed| {
            let left_out = |why| {
                let (app, src) = (&self.app, &*font.src);
                Channel::Compositor
                    .warn(format!("{app}'s font {src} is left out: {why}"))
                    .about("font", src)
                    .say();
            };
            read(font).map_err(left_out).ok()
        };
        self.fonts.iter().filter_map(told).collect()
    }
}

/// The lightest and the heaviest weight of a listed font, whose weight is `"400"` or `"200 900"`,
/// and whether it is italic.
fn style(font: &Listed) -> ((u16, u16), bool) {
    let weight = font.weight.as_deref().unwrap_or_default();
    let mut each = weight.split(' ').flat_map(str::parse);
    let light = each.next().unwrap_or(400);
    let weights = (light, each.next().unwrap_or(light));
    (weights, font.style == Some(ThemeFontStyle::Italic))
}

/// The fonts asked for last, and the machine's.
#[derive(Default)]
pub struct ThemeFonts {
    brought: Brought,
    /// How often that changed.
    turn: u64,
    /// The machine's alone, kept from the first theme that brings some on.
    machine: Arc<Mutex<Option<Fonts>>>,
}

impl ThemeFonts {
    /// Ask for `brought`: its turn, if it is not what was asked for last.
    fn ask(&mut self, brought: &Brought) -> Option<u64> {
        (self.brought != *brought).then(|| {
            self.brought = brought.clone();
            self.turn += 1;
            self.turn
        })
    }
}

/// The machine's fonts with a theme's, `fonts`, ahead of them.
fn themed(machine: &Mutex<Option<Fonts>>, fonts: &[ThemeFont]) -> Fonts {
    let mut machine = machine.lock().unwrap_or_else(PoisonError::into_inner);
    machine.get_or_insert_with(Fonts::system).themed(fonts)
}

impl CompositorWindow {
    /// Text in the fonts of the theme of `table`, as soon as they are read.
    pub(super) fn follow_fonts(&mut self, table: &TokenTable) {
        let apps = match table.theme.as_str() {
            "" => Vec::new(),
            _ => self.desk.core.apps(),
        };
        let brought = Brought::of(&table.theme, apps);
        let Some(turn) = self.fonts.ask(&brought) else {
            return;
        };
        let (desk, machine) = (Arc::clone(&self.desk), Arc::clone(&self.fonts.machine));
        let make = move || {
            let fonts = brought.read(|src| desk.core.app_file(&brought.app, src));
            let made = themed(&machine, &fonts);
            desk.pump.run(move |shell, _| {
                if let Some(window) = shell.compositor.as_mut() {
                    window.set_fonts(turn, made);
                }
            });
        };
        let spawned = std::thread::Builder::new()
            .name("desk-fonts".to_owned())
            .spawn(make);
        if let Err(why) = spawned {
            Channel::Compositor
                .warn(format!("the theme's fonts are not read: {why}"))
                .say();
        }
    }

    /// Text in `fonts`, unless others were asked for since `turn`.
    fn set_fonts(&mut self, turn: u64, fonts: Fonts) {
        if turn != self.fonts.turn {
            return;
        }
        let before = self.shared.lock().compositor.set_fonts(fonts);
        // They take a moment to go, so not under the lock.
        drop(before);
        // A title that shows is as large as its text, and the scene is laid out again.
        self.tip_place();
    }
}

#[cfg(test)]
#[path = "theme_fonts_tests.rs"]
mod tests;
