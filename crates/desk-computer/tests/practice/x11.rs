//! The practice window on X11, and what reaches it.

use std::error::Error;
use std::time::Instant;

use x11rb::connection::Connection as _;
use x11rb::protocol::Event;
use x11rb::protocol::xproto::{
    Atom, AtomEnum, ButtonPressEvent, ChangeGCAux, ChangeWindowAttributesAux, ConnectionExt as _,
    CreateGCAux, CreateWindowAux, EventMask, Gcontext, KeyButMask, KeyPressEvent,
    MotionNotifyEvent, PropMode, Rectangle, Window, WindowClass,
};
use x11rb::rust_connection::RustConnection;
use x11rb::wrapper::ConnectionExt as _;

use super::ring;
use super::seen::{BACKGROUND, HEIGHT, Seen, TITLE, WIDTH, What};
use super::shown::Shown;
use super::stack;
use super::window::{ends_with_its_starter, place};

pub type Answer<T> = Result<T, Box<dyn Error>>;

/// Presses this near in time and place are one click after another, as toolkits count them.
const AGAIN_MS: u32 = 400;
const AGAIN_POINTS: i16 = 4;

struct Practice {
    conn: RustConnection,
    window: Window,
    ring: Window,
    pen: Gcontext,
    front: Atom,
    clipboard: Atom,
    utf8: Atom,
    shown: Shown,
    since: Instant,
    /// The last press: its button, when, where, and which in a row it was.
    last: Option<(u8, u32, i16, i16, u32)>,
}

/// Open the window and say what reaches it, until the program ends.
pub fn run() -> Answer<()> {
    let mut practice = Practice::open()?;
    let both = [practice.window, practice.ring];
    ends_with_its_starter(move || {
        let _ = stack::leave(both);
    });
    practice.paint()?;
    let root = practice.conn.setup().roots[0].root;
    let at = practice
        .conn
        .translate_coordinates(practice.window, root, 0, 0)?
        .reply()?;
    practice.say(Seen {
        x: at.dst_x.into(),
        y: at.dst_y.into(),
        window: practice.window,
        ..Seen::default()
    });
    loop {
        let event = practice.conn.wait_for_event()?;
        practice.on(&event)?;
    }
}

impl Practice {
    fn open() -> Answer<Self> {
        let (conn, screen) = RustConnection::connect(None)?;
        let root = conn.setup().roots[screen].root;
        let window = conn.generate_id()?;
        let at = place();
        let events = EventMask::EXPOSURE
            | EventMask::BUTTON_PRESS
            | EventMask::BUTTON_RELEASE
            | EventMask::BUTTON_MOTION
            | EventMask::KEY_PRESS;
        conn.create_window(
            x11rb::COPY_DEPTH_FROM_PARENT,
            window,
            root,
            at.0,
            at.1,
            WIDTH.unsigned_abs(),
            HEIGHT.unsigned_abs(),
            0,
            WindowClass::INPUT_OUTPUT,
            x11rb::COPY_FROM_PARENT,
            &CreateWindowAux::new()
                .background_pixel(BACKGROUND)
                .event_mask(events),
        )?;
        let (name, utf8) = (atom(&conn, "_NET_WM_NAME")?, atom(&conn, "UTF8_STRING")?);
        conn.change_property8(PropMode::REPLACE, window, name, utf8, TITLE.as_bytes())?;
        let (owner, pid) = (atom(&conn, "_NET_WM_PID")?, [std::process::id()]);
        conn.change_property32(PropMode::REPLACE, window, owner, AtomEnum::CARDINAL, &pid)?;
        let pen = conn.generate_id()?;
        conn.create_gc(pen, window, &CreateGCAux::new())?;
        conn.map_window(window)?;
        let ring = ring::over(&conn, at)?;
        // What a window manager is asked for comes by the root window.
        let asks = ChangeWindowAttributesAux::new().event_mask(EventMask::SUBSTRUCTURE_NOTIFY);
        conn.change_window_attributes(root, &asks)?;
        stack::come_to_front(&conn, [window, ring])?;
        Ok(Self {
            front: atom(&conn, stack::FRONT)?,
            clipboard: atom(&conn, "CLIPBOARD")?,
            utf8,
            conn,
            window,
            ring,
            pen,
            shown: Shown::new(),
            since: Instant::now(),
            last: None,
        })
    }

    fn paint(&self) -> Answer<()> {
        for part in self.shown.areas() {
            let color = ChangeGCAux::new().foreground(part.color);
            self.conn.change_gc(self.pen, &color)?;
            let area = Rectangle {
                x: part.x,
                y: part.y,
                width: part.width.unsigned_abs(),
                height: part.height.unsigned_abs(),
            };
            self.conn
                .poly_fill_rectangle(self.window, self.pen, &[area])?;
        }
        self.conn.flush()?;
        Ok(())
    }

    fn on(&mut self, event: &Event) -> Answer<()> {
        match event {
            Event::ButtonPress(press) => self.press(press)?,
            Event::ButtonRelease(release) if release.detail <= 3 => {
                self.say(self.at(What::Up, release));
            }
            Event::MotionNotify(motion) => self.moved(motion)?,
            Event::KeyPress(key) => self.key(key)?,
            Event::SelectionNotify(given) if given.property != x11rb::NONE => self.pasted()?,
            Event::ClientMessage(ask) if (ask.window, ask.type_) == (self.window, self.front) => {
                stack::come_to_front(&self.conn, [self.window, self.ring])?;
            }
            Event::Expose(_) => self.paint()?,
            _ => {}
        }
        Ok(())
    }

    fn press(&mut self, press: &ButtonPressEvent) -> Answer<()> {
        let (x, y) = (press.event_x, press.event_y);
        if let Some((dx, dy)) = wheel(press.detail) {
            let mut turned = self.at(What::Scroll, press);
            (turned.dx, turned.dy) = (dx, dy);
            turned.button.clear();
            self.say(turned);
            self.shown.turn(dy);
            return self.paint();
        }
        let clicks = match self.last {
            Some((button, when, lx, ly, count))
                if button == press.detail
                    && press.time.saturating_sub(when) <= AGAIN_MS
                    && (x - lx).abs() <= AGAIN_POINTS
                    && (y - ly).abs() <= AGAIN_POINTS =>
            {
                count + 1
            }
            _ => 1,
        };
        self.last = Some((press.detail, press.time, x, y, clicks));
        let mut down = self.at(What::Down, press);
        down.clicks = clicks;
        self.say(down);
        if self.shown.press(x, y) {
            self.paint()?;
        }
        Ok(())
    }

    fn moved(&mut self, motion: &MotionNotifyEvent) -> Answer<()> {
        let (x, y) = (motion.event_x, motion.event_y);
        self.say(Seen {
            what: What::Drag,
            x: x.into(),
            y: y.into(),
            held: held(motion.state),
            ..self.now()
        });
        if self.shown.drag(x, y) {
            self.paint()?;
        }
        Ok(())
    }

    /// A key, read from the keyboard map as it is now: the desk maps a character the layout lacks
    /// onto a spare key for a moment.
    fn key(&mut self, press: &KeyPressEvent) -> Answer<()> {
        let map = self.conn.get_keyboard_mapping(press.detail, 1)?.reply()?;
        let shift = u16::from(press.state) & u16::from(KeyButMask::SHIFT) != 0;
        let column = |n: usize| map.keysyms.get(n).copied().filter(|keysym| *keysym != 0);
        let Some(keysym) = column(usize::from(shift)).or_else(|| column(0)) else {
            return Ok(());
        };
        let Some(text) = named(keysym).map(str::to_owned).or_else(|| {
            let typed = char::from_u32(keysym.checked_sub(0x0100_0000).unwrap_or(keysym))?;
            // Between them are the keys that only a name tells: Shift, the arrows, the keypad.
            (!(0xfe00..0x0100_0000).contains(&keysym)).then(|| typed.to_string())
        }) else {
            return Ok(());
        };
        let seen = Seen {
            what: What::Key,
            text,
            held: held(press.state),
            ..self.now()
        };
        if seen.text == "v" && seen.held == ["ctrl"] {
            // The clipboard's text comes into a property of the window's, named as it is.
            let (window, from) = (self.window, self.clipboard);
            self.conn
                .convert_selection(window, from, self.utf8, from, press.time)?;
        }
        if let Some(text) = seen.typed() {
            self.shown.write(text);
        }
        self.say(seen);
        self.paint()
    }

    /// The clipboard's text came, after the paste chord asked for it.
    fn pasted(&mut self) -> Answer<()> {
        let given = self
            .conn
            .get_property(true, self.window, self.clipboard, self.utf8, 0, 1 << 16)?
            .reply()?;
        let text = String::from_utf8_lossy(&given.value).into_owned();
        self.shown.write(&text);
        self.say(Seen {
            what: What::Pasted,
            text,
            ..self.now()
        });
        self.paint()
    }

    fn now(&self) -> Seen {
        Seen {
            ms: u64::try_from(self.since.elapsed().as_millis()).unwrap_or(u64::MAX),
            ..Seen::default()
        }
    }

    fn at(&self, what: What, press: &ButtonPressEvent) -> Seen {
        Seen {
            what,
            x: press.event_x.into(),
            y: press.event_y.into(),
            button: match press.detail {
                1 => "left",
                2 => "middle",
                _ => "right",
            }
            .to_owned(),
            held: held(press.state),
            ..self.now()
        }
    }

    fn say(&self, seen: Seen) {
        println!("{}", seen.line());
    }
}

pub fn atom(conn: &RustConnection, name: &str) -> Answer<Atom> {
    Ok(conn.intern_atom(false, name.as_bytes())?.reply()?.atom)
}

/// The lines a wheel button turns, across and down.
fn wheel(button: u8) -> Option<(i32, i32)> {
    match button {
        4 => Some((0, -1)),
        5 => Some((0, 1)),
        6 => Some((-1, 0)),
        7 => Some((1, 0)),
        _ => None,
    }
}

fn held(state: KeyButMask) -> Vec<String> {
    let state = u16::from(state);
    [
        ("cmd", KeyButMask::MOD4),
        ("ctrl", KeyButMask::CONTROL),
        ("option", KeyButMask::MOD1),
        ("shift", KeyButMask::SHIFT),
    ]
    .into_iter()
    .filter(|(_, mask)| state & u16::from(*mask) != 0)
    .map(|(name, _)| name.to_owned())
    .collect()
}

/// The names of the keys that type nothing.
fn named(keysym: u32) -> Option<&'static str> {
    Some(match keysym {
        0xff0d => "return",
        0xff09 => "tab",
        0xff1b => "escape",
        0xff08 => "delete",
        0xffff => "forward-delete",
        0xff51 => "left",
        0xff52 => "up",
        0xff53 => "right",
        0xff54 => "down",
        0xffc2 => "f5",
        _ => return None,
    })
}
