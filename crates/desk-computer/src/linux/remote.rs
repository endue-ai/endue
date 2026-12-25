//! Input on Wayland: the RemoteDesktop portal, with a ScreenCast source so the pointer can move to
//! absolute points (motion is given within a stream, one per monitor). Starting the session shows
//! the desktop's dialog once; the session asks persist mode 2, and the restore token the portal
//! answers is kept (`token`), so the next start of the desk is not asked again. A token the
//! portal refuses is forgotten.

use std::sync::Mutex;
use std::time::Duration;

use zbus::{Connection, OwnedObjectPath, OwnedVariant, Structure, Variant};

use super::bus;
use super::keysyms;
use super::portal::{self, Results};
use super::token::TokenStore;
use crate::input::Event;
use crate::{Error, ErrorCode, Point, Rect, invalid};

const REMOTE: &str = "org.freedesktop.portal.RemoteDesktop";
const SCREEN_CAST: &str = "org.freedesktop.portal.ScreenCast";
/// How long the person may take to answer the portal's dialog.
const DIALOG: Duration = Duration::from_secs(180);
/// Keyboard and pointer.
const DEVICES: u32 = 1 | 2;
/// Monitors.
const MONITOR: u32 = 1;
/// Persist until the person revokes it.
const PERSIST: u32 = 2;

/// One monitor the session streams, in the compositor's logical coordinates.
#[derive(Debug, Clone, PartialEq)]
pub(crate) struct Stream {
    pub node: u32,
    pub bounds: Rect,
}

struct Session {
    handle: OwnedObjectPath,
    streams: Vec<Stream>,
}

/// The portal on the session bus, and the RemoteDesktop session once started.
pub(crate) struct Remote {
    connection: Connection,
    store: TokenStore,
    session: Mutex<Option<Session>>,
}

impl Remote {
    pub(crate) fn new(connection: Connection, store: TokenStore) -> Self {
        Self {
            connection,
            store,
            session: Mutex::new(None),
        }
    }

    /// Whether the portal offers remote control, and at which version.
    pub(crate) fn version(&self) -> Option<u32> {
        let connection = self.connection.clone();
        bus::run(bus::CALL_TIMEOUT, "asking the portal", async move {
            Ok(portal::version(&connection, REMOTE).await)
        })
        .ok()
        .flatten()
    }

    /// A session is running, or a token is kept that starts one without asking.
    pub(crate) fn allowed(&self) -> bool {
        self.running() || self.store.read().is_some()
    }

    pub(crate) fn running(&self) -> bool {
        self.session
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .is_some()
    }

    /// The monitors, starting the session (and the dialog, without a kept token) if needed.
    pub(crate) fn streams(&self) -> Result<Vec<Stream>, Error> {
        let mut session = self.session.lock().unwrap_or_else(|e| e.into_inner());
        if session.is_none() {
            *session = Some(self.start()?);
        }
        Ok(session
            .as_ref()
            .map(|s| s.streams.clone())
            .unwrap_or_default())
    }

    fn start(&self) -> Result<Session, Error> {
        let Some(version) = self.version() else {
            return Err(Error::new(
                ErrorCode::Unsupported,
                "input on Wayland needs the desktop portal's RemoteDesktop, which this desktop \
                 does not offer; install xdg-desktop-portal with this desktop's backend \
                 (GNOME 41+, KDE Plasma 5.27+), or use an X11 session",
            ));
        };
        let token = (version >= 2).then(|| self.store.read()).flatten();
        let had_token = token.is_some();
        let connection = self.connection.clone();
        let started = bus::run(DIALOG, "starting remote control", async move {
            start(&connection, version, token).await
        });
        match started {
            Ok((session, kept)) => {
                if let Some(kept) = kept {
                    self.store.write(&kept)?;
                }
                Ok(session)
            }
            Err(error) => {
                if had_token {
                    self.store.forget();
                }
                Err(error)
            }
        }
    }

    /// Post one event into the session.
    pub(crate) fn post(&self, event: &Event) -> Result<(), Error> {
        let streams = self.streams()?;
        let handle = self
            .session
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .as_ref()
            .map(|s| s.handle.clone())
            .ok_or_else(|| invalid("the remote control session ended"))?;
        let calls = calls(event, &streams)?;
        let connection = self.connection.clone();
        let sent = bus::run(bus::CALL_TIMEOUT * 2, "input", async move {
            for (method, body) in calls {
                let empty = portal::Options::new();
                let result = match body {
                    Body::Motion(node, x, y) => {
                        notify(&connection, method, &(&handle, empty, node, x, y)).await
                    }
                    Body::Button(code, state) | Body::Key(code, state) => {
                        notify(&connection, method, &(&handle, empty, code, state)).await
                    }
                    Body::Axis(axis, steps) => {
                        notify(&connection, method, &(&handle, empty, axis, steps)).await
                    }
                };
                result.map_err(|e| bus::failed("input through the portal", &e))?;
            }
            Ok(())
        });
        if sent.is_err() {
            // The person may have stopped sharing from the desktop's indicator: start again
            // next time, which asks again if the token went with it.
            *self.session.lock().unwrap_or_else(|e| e.into_inner()) = None;
        }
        sent
    }
}

async fn notify<B>(connection: &Connection, method: &str, body: &B) -> zbus::Result<()>
where
    B: serde::Serialize + zbus::DynamicType,
{
    connection
        .call_method(
            Some(portal::DESKTOP),
            portal::PATH,
            Some(REMOTE),
            method,
            body,
        )
        .await
        .map(drop)
}

enum Body {
    Motion(u32, f64, f64),
    Button(i32, u32),
    Key(i32, u32),
    Axis(u32, i32),
}

/// The portal calls of one event.
fn calls(event: &Event, streams: &[Stream]) -> Result<Vec<(&'static str, Body)>, Error> {
    let motion = |to: Point| -> Result<(&'static str, Body), Error> {
        let stream = streams
            .iter()
            .find(|s| s.bounds.contains(to))
            .ok_or_else(|| invalid(format!("{to} is on no monitor the session shares")))?;
        let (x, y) = (to.x - stream.bounds.x, to.y - stream.bounds.y);
        Ok((
            "NotifyPointerMotionAbsolute",
            Body::Motion(stream.node, x, y),
        ))
    };
    // The portal takes a keysym as D-Bus's int32: the same 32 bits.
    let key = |keysym: u32, state: u32| {
        (
            "NotifyKeyboardKeysym",
            Body::Key(keysym.cast_signed(), state),
        )
    };
    Ok(match event {
        Event::Move { to } | Event::Drag { to, .. } => vec![motion(*to)?],
        Event::Down { button, .. } => vec![(
            "NotifyPointerButton",
            Body::Button(keysyms::evdev_button(*button), 1),
        )],
        Event::Up { button, .. } => vec![(
            "NotifyPointerButton",
            Body::Button(keysyms::evdev_button(*button), 0),
        )],
        Event::Scroll { dx, dy } => {
            let mut calls = Vec::new();
            if *dy != 0 {
                calls.push(("NotifyPointerAxisDiscrete", Body::Axis(0, *dy)));
            }
            if *dx != 0 {
                calls.push(("NotifyPointerAxisDiscrete", Body::Axis(1, *dx)));
            }
            calls
        }
        Event::KeyDown { key: k, .. } | Event::KeyUp { key: k, .. } => {
            let keysym =
                keysyms::key(*k).ok_or_else(|| invalid(format!("{k:?} has no key on Linux")))?;
            let state = u32::from(matches!(event, Event::KeyDown { .. }));
            vec![key(keysym, state)]
        }
        Event::Text { text } => {
            let mut calls = Vec::new();
            for c in text.chars() {
                let keysym = keysyms::char_keysym(c)
                    .ok_or_else(|| invalid(format!("U+{:04X} cannot be typed", u32::from(c))))?;
                calls.push(key(keysym, 1));
                calls.push(key(keysym, 0));
            }
            calls
        }
    })
}

/// CreateSession, SelectDevices (with the kept token), SelectSources, Start: the session, its
/// streams, and the token to keep.
async fn start(
    connection: &Connection,
    version: u32,
    token: Option<String>,
) -> Result<(Session, Option<String>), Error> {
    let what = "starting remote control";
    let created = portal::request(connection, REMOTE, "CreateSession", what, |mut options| {
        options.insert("session_handle_token", Variant::from(portal::token()));
        (options,)
    })
    .await?;
    let handle = session_handle(created).ok_or_else(|| {
        Error::new(
            ErrorCode::IoError,
            format!("{what}: the portal answered no session"),
        )
    })?;
    let devices = handle.clone();
    portal::request(
        connection,
        REMOTE,
        "SelectDevices",
        what,
        move |mut options| {
            options.insert("types", Variant::from(DEVICES));
            if version >= 2 {
                options.insert("persist_mode", Variant::from(PERSIST));
                if let Some(token) = token {
                    options.insert("restore_token", Variant::from(token));
                }
            }
            (devices, options)
        },
    )
    .await?;
    let sources = handle.clone();
    portal::request(
        connection,
        SCREEN_CAST,
        "SelectSources",
        what,
        move |mut options| {
            options.insert("types", Variant::from(MONITOR));
            options.insert("multiple", Variant::from(true));
            (sources, options)
        },
    )
    .await?;
    let starting = handle.clone();
    let mut results = portal::request(connection, REMOTE, "Start", what, move |options| {
        (starting, "", options)
    })
    .await?;
    let streams = results.remove("streams").map(streams).unwrap_or_default();
    if streams.is_empty() {
        return Err(Error::new(
            ErrorCode::PermissionDenied,
            format!(
                "{what}: no screen was shared, so the pointer has nowhere to go; share the screens"
            ),
        ));
    }
    let kept = results
        .remove("restore_token")
        .and_then(|token| String::try_from(token).ok());
    Ok((Session { handle, streams }, kept))
}

fn session_handle(mut results: Results) -> Option<OwnedObjectPath> {
    let value = results.remove("session_handle")?;
    let text = match String::try_from(value.try_clone().ok()?) {
        Ok(text) => text,
        Err(_) => OwnedObjectPath::try_from(value).ok()?.as_str().to_owned(),
    };
    OwnedObjectPath::try_from(text).ok()
}

/// `a(ua{sv})`: each stream's node and its `position` and `size`.
fn streams(value: OwnedVariant) -> Vec<Stream> {
    let Ok(items) = Vec::<Structure<'_>>::try_from(value) else {
        return Vec::new();
    };
    items
        .into_iter()
        .filter_map(|item| {
            let mut fields = item.into_fields().into_iter();
            let node = u32::try_from(fields.next()?).ok()?;
            let Variant::Dict(properties) = fields.next()? else {
                return None;
            };
            let mut position = (0, 0);
            let mut size = None;
            for (key, value) in properties.iter() {
                let Variant::Str(key) = key else { continue };
                match key.as_str() {
                    "position" => position = pair(value).unwrap_or((0, 0)),
                    "size" => size = pair(value),
                    _ => {}
                }
            }
            let (width, height) = size.filter(|&(w, h)| w > 0 && h > 0)?;
            Some(Stream {
                node,
                bounds: Rect::new(
                    f64::from(position.0),
                    f64::from(position.1),
                    f64::from(width),
                    f64::from(height),
                ),
            })
        })
        .collect()
}

fn pair(value: &Variant<'_>) -> Option<(i32, i32)> {
    let value = match value {
        Variant::Variant(inner) => inner.as_ref(),
        other => other,
    };
    let Variant::Structure(fields) = value else {
        return None;
    };
    match fields.fields() {
        [Variant::I32(a), Variant::I32(b)] => Some((*a, *b)),
        _ => None,
    }
}
