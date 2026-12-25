//! Input on X11 through XTest: the pointer moves to root-window pixels, buttons and the wheel are
//! X buttons, keys are the keycodes the keyboard map gives their keysyms. Text types each
//! character by its keysym; one the layout lacks is mapped onto a spare keycode for the moment
//! it is typed, as xdotool does, so any script types as written.

use std::thread;
use std::time::Duration;

use x11rb::connection::Connection as _;
use x11rb::protocol::xproto::{
    BUTTON_PRESS_EVENT, BUTTON_RELEASE_EVENT, ConnectionExt as _, KEY_PRESS_EVENT,
    KEY_RELEASE_EVENT, KeyButMask, MOTION_NOTIFY_EVENT,
};
use x11rb::protocol::xtest::ConnectionExt as _;

use super::keysyms::{self, KeyMap};
use super::numbers::coordinate;
use super::x11::{X11, failed};
use crate::input::Event;
use crate::{Error, ErrorCode, Point, invalid};

/// How long a client gets to see a remapped keycode before it is pressed and after.
const REMAP_SETTLE: Duration = Duration::from_millis(20);
const SHIFT: u32 = 0xffe1;

impl X11 {
    /// Whether the server has XTest.
    pub(crate) fn has_xtest(&self) -> bool {
        self.conn
            .xtest_get_version(2, 2)
            .ok()
            .and_then(|c| c.reply().ok())
            .is_some()
    }

    /// Whether a button of the pointer is down now.
    pub(crate) fn pressing(&self) -> Result<bool, Error> {
        let held = KeyButMask::BUTTON1 | KeyButMask::BUTTON2 | KeyButMask::BUTTON3;
        let reply = self
            .conn
            .query_pointer(self.root)
            .map_err(|e| failed("reading the pointer", e))?
            .reply()
            .map_err(|e| failed("reading the pointer", e))?;
        Ok(u16::from(reply.mask) & u16::from(held) != 0)
    }

    fn fake(&self, kind: u8, detail: u8, at: Option<Point>) -> Result<(), Error> {
        let (x, y) = at
            .map(|p| (coordinate(p.x), coordinate(p.y)))
            .unwrap_or((0, 0));
        self.conn
            .xtest_fake_input(kind, detail, 0, self.root, x, y, 0)
            .map_err(|e| failed("input", e))?;
        Ok(())
    }

    /// Move the pointer to `at`, unless it is there: a move to the same place between a press and
    /// its release is a drag of nothing to the app that gets it.
    fn reach(&self, at: Point) -> Result<(), Error> {
        let whole = |point: Point| (coordinate(point.x), coordinate(point.y));
        if whole(self.pointer()?) == whole(at) {
            return Ok(());
        }
        self.fake(MOTION_NOTIFY_EVENT, 0, Some(at))
    }

    fn keymap(&self) -> Result<KeyMap, Error> {
        let mut cached = self.keymap.lock().unwrap_or_else(|e| e.into_inner());
        if let Some(map) = cached.as_ref() {
            return Ok(map.clone());
        }
        let setup = self.conn.setup();
        let (min, max) = (setup.min_keycode, setup.max_keycode);
        let reply = self
            .conn
            .get_keyboard_mapping(min, max - min + 1)
            .map_err(|e| failed("reading the keyboard map", e))?
            .reply()
            .map_err(|e| failed("reading the keyboard map", e))?;
        let map = KeyMap {
            min_keycode: min,
            per: reply.keysyms_per_keycode,
            keysyms: reply.keysyms,
        };
        *cached = Some(map.clone());
        Ok(map)
    }

    fn key(&self, keycode: u8, down: bool) -> Result<(), Error> {
        let kind = if down {
            KEY_PRESS_EVENT
        } else {
            KEY_RELEASE_EVENT
        };
        self.fake(kind, keycode, None)
    }

    /// Press and release the key of `keysym`, with Shift where the map puts it in the second
    /// column, or on a spare keycode where the map lacks it.
    fn type_keysym(&self, keysym: u32) -> Result<(), Error> {
        let map = self.keymap()?;
        if let Some((code, shifted)) = map.find(keysym) {
            let shift = if shifted {
                map.find(SHIFT).map(|(c, _)| c)
            } else {
                None
            };
            if let Some(shift) = shift {
                self.key(shift, true)?;
            }
            self.key(code, true)?;
            self.key(code, false)?;
            if let Some(shift) = shift {
                self.key(shift, false)?;
            }
            return Ok(());
        }
        let spare = map.spare().ok_or_else(|| {
            Error::new(
                ErrorCode::Unsupported,
                "the keyboard map has no free key to type this character with",
            )
        })?;
        let remap = |keysym: u32| {
            let row = vec![keysym; usize::from(map.per.max(1))];
            self.conn
                .change_keyboard_mapping(1, spare, map.per.max(1), &row)
                .map_err(|e| failed("mapping a key", e))?;
            self.sync()
        };
        remap(keysym)?;
        thread::sleep(REMAP_SETTLE);
        let typed = self.key(spare, true).and_then(|()| self.key(spare, false));
        self.sync()?;
        thread::sleep(REMAP_SETTLE);
        remap(0)?;
        typed
    }

    fn sync(&self) -> Result<(), Error> {
        self.conn
            .get_input_focus()
            .map_err(|e| failed("input", e))?
            .reply()
            .map_err(|e| failed("input", e))?;
        Ok(())
    }

    /// Post one event.
    pub(crate) fn post(&self, event: &Event) -> Result<(), Error> {
        match event {
            Event::Move { to } | Event::Drag { to, .. } => {
                self.fake(MOTION_NOTIFY_EVENT, 0, Some(*to))?
            }
            Event::Down { at, button, .. } => {
                self.reach(*at)?;
                self.fake(BUTTON_PRESS_EVENT, keysyms::x_button(*button), None)?;
            }
            Event::Up { at, button, .. } => {
                self.reach(*at)?;
                self.fake(BUTTON_RELEASE_EVENT, keysyms::x_button(*button), None)?;
            }
            Event::Scroll { dx, dy } => {
                for (button, times) in keysyms::x_scroll(*dx, *dy) {
                    for _ in 0..times {
                        self.fake(BUTTON_PRESS_EVENT, button, None)?;
                        self.fake(BUTTON_RELEASE_EVENT, button, None)?;
                    }
                }
            }
            Event::KeyDown { key, .. } | Event::KeyUp { key, .. } => {
                let keysym = keysyms::key(*key)
                    .ok_or_else(|| invalid(format!("{key:?} has no key on Linux")))?;
                let (code, _) = self.keymap()?.find(keysym).ok_or_else(|| {
                    Error::new(
                        ErrorCode::Unsupported,
                        format!("the keyboard layout has no key for {key:?}"),
                    )
                })?;
                self.key(code, matches!(event, Event::KeyDown { .. }))?;
            }
            Event::Text { text } => {
                for c in text.chars() {
                    let keysym = keysyms::char_keysym(c).ok_or_else(|| {
                        invalid(format!("U+{:04X} cannot be typed", u32::from(c)))
                    })?;
                    self.type_keysym(keysym)?;
                }
            }
        }
        self.conn.flush().map_err(|e| failed("input", e))
    }
}
