//! The X11 clipboard: the `CLIPBOARD` selection through `x11rb`'s pure-Rust connection.
//!
//! One hidden window does everything. A thread (`desk-clipboard-x11`) waits for its events: XFixes
//! tells it of every new owner of the selection, which advances the count; it answers other apps'
//! requests for the desk's own copy; and it hands a read's `SelectionNotify` and `PropertyNotify`
//! to the caller waiting for them. `state` asks the owner for `TARGETS` once per count, never for
//! the text. A read takes `INCR` transfers; a write serves one request's worth of text (about
//! 16 MB with BIG-REQUESTS) and refuses more.

use std::path::PathBuf;
use std::sync::mpsc::{self, Receiver, Sender};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::Instant;

use x11rb::connection::{Connection, RequestConnection};
use x11rb::protocol::Event;
use x11rb::protocol::xfixes::{ConnectionExt as _, SelectionEventMask};
use x11rb::protocol::xproto::{
    Atom, AtomEnum, ConnectionExt as _, CreateWindowAux, EventMask, PropMode, Property,
    SELECTION_NOTIFY_EVENT, SelectionNotifyEvent, SelectionRequestEvent, Window, WindowClass,
};
use x11rb::rust_connection::RustConnection;
use x11rb::wrapper::ConnectionExt as _;
use x11rb::{COPY_DEPTH_FROM_PARENT, COPY_FROM_PARENT, CURRENT_TIME, NONE};

mod atoms;

use super::linux::{
    ANSWER, Counter, Offer, Owned, classify, decode, io_error, lock, offered, plain, text_only,
};
use super::{Clipboard, Marks, Picture, Saved, State, check_text, save_text};
use crate::Error;
use atoms::Atoms;

/// How often `state` reads again when the count moved while it asked for the targets.
const STATE_TRIES: usize = 3;
/// Room for a `ChangeProperty` request's own fields.
const REQUEST_HEADER: usize = 64;

struct Shared {
    conn: RustConnection,
    window: Window,
    atoms: Atoms,
    /// The longest text one `ChangeProperty` carries.
    most: usize,
    owned: Mutex<Option<Owned>>,
    counter: Counter,
    /// The count the targets were read at, with what they said.
    cache: Mutex<Option<(u64, Offer)>>,
    /// One read at a time; the events for it go to `heard` while it waits.
    reading: Mutex<()>,
    heard: Mutex<Option<Sender<Event>>>,
}

pub(super) struct X11Clipboard {
    shared: Arc<Shared>,
}

impl X11Clipboard {
    pub(super) fn connect() -> Result<Self, Error> {
        let (conn, screen) = RustConnection::connect(None).map_err(io_error)?;
        let root = conn
            .setup()
            .roots
            .get(screen)
            .ok_or_else(|| io_error("the X server named no such screen"))?
            .root;
        let window = conn.generate_id().map_err(io_error)?;
        let aux = CreateWindowAux::new().event_mask(EventMask::PROPERTY_CHANGE);
        conn.create_window(
            COPY_DEPTH_FROM_PARENT,
            window,
            root,
            0,
            0,
            1,
            1,
            0,
            WindowClass::INPUT_ONLY,
            COPY_FROM_PARENT,
            &aux,
        )
        .map_err(io_error)?;
        let atoms = Atoms::intern(&conn)?;
        conn.xfixes_query_version(5, 0)
            .map_err(io_error)?
            .reply()
            .map_err(|err| io_error(format!("XFixes is missing: {err}")))?;
        let watched = SelectionEventMask::SET_SELECTION_OWNER
            | SelectionEventMask::SELECTION_WINDOW_DESTROY
            | SelectionEventMask::SELECTION_CLIENT_CLOSE;
        conn.xfixes_select_selection_input(window, atoms.clipboard, watched)
            .map_err(io_error)?;
        conn.flush().map_err(io_error)?;
        let most = conn.maximum_request_bytes().saturating_sub(REQUEST_HEADER);
        let shared = Arc::new(Shared {
            conn,
            window,
            atoms,
            most,
            owned: Mutex::new(None),
            counter: Counter::default(),
            cache: Mutex::new(None),
            reading: Mutex::new(()),
            heard: Mutex::new(None),
        });
        let serving = Arc::clone(&shared);
        thread::Builder::new()
            .name("desk-clipboard-x11".to_owned())
            .spawn(move || serving.serve())
            .map_err(io_error)?;
        Ok(Self { shared })
    }
}

impl Shared {
    /// The thread's loop, until the connection breaks.
    fn serve(&self) {
        while let Ok(event) = self.conn.wait_for_event() {
            match event {
                Event::XfixesSelectionNotify(e) if e.selection == self.atoms.clipboard => {
                    self.counter.advance();
                }
                Event::SelectionRequest(request) => {
                    let _ = self.answer(&request);
                }
                Event::SelectionClear(e) if e.selection == self.atoms.clipboard => {
                    // A write may have taken the selection back since this was sent.
                    if self.owner().ok() != Some(self.window) {
                        *lock(&self.owned) = None;
                    }
                }
                Event::SelectionNotify(_) | Event::PropertyNotify(_) => {
                    if let Some(heard) = lock(&self.heard).as_ref() {
                        let _ = heard.send(event);
                    }
                }
                _ => {}
            }
        }
    }

    fn owner(&self) -> Result<Window, Error> {
        let reply = self.conn.get_selection_owner(self.atoms.clipboard);
        Ok(reply.map_err(io_error)?.reply().map_err(io_error)?.owner)
    }

    /// Answer another app's request for the desk's copy: the targets, the text, or the hint.
    fn answer(&self, request: &SelectionRequestEvent) -> Result<(), Error> {
        let property = match request.property {
            NONE => request.target,
            property => property,
        };
        let owned = lock(&self.owned).clone();
        let served = match owned {
            Some(owned) if request.selection == self.atoms.clipboard => {
                self.put(request.requestor, property, request.target, &owned)?
            }
            _ => false,
        };
        let notify = SelectionNotifyEvent {
            response_type: SELECTION_NOTIFY_EVENT,
            sequence: 0,
            time: request.time,
            requestor: request.requestor,
            selection: request.selection,
            target: request.target,
            property: if served { property } else { NONE },
        };
        self.conn
            .send_event(false, request.requestor, EventMask::NO_EVENT, notify)
            .map_err(io_error)?;
        self.conn.flush().map_err(io_error)
    }

    /// Put `target` of `owned` on the requestor's property; `false` for a target not served.
    fn put(&self, to: Window, property: Atom, target: Atom, owned: &Owned) -> Result<bool, Error> {
        if target == self.atoms.targets {
            let mut atoms = vec![self.atoms.targets];
            atoms.extend(
                offered(owned.marks)
                    .iter()
                    .filter_map(|n| self.atoms.atom(n)),
            );
            let kind = AtomEnum::ATOM;
            self.conn
                .change_property32(PropMode::REPLACE, to, property, kind, &atoms)
                .map_err(io_error)?;
            return Ok(true);
        }
        let bytes = self.atoms.name(target).and_then(|name| owned.bytes(name));
        let Some(bytes) = bytes.filter(|bytes| bytes.len() <= self.most) else {
            return Ok(false);
        };
        self.conn
            .change_property8(PropMode::REPLACE, to, property, target, &bytes)
            .map_err(io_error)?;
        Ok(true)
    }

    /// Ask the owner for `target`: its type and bytes, `None` when it refuses.
    fn convert(&self, target: Atom) -> Result<Option<(Atom, Vec<u8>)>, Error> {
        let _one = lock(&self.reading);
        let (sender, heard) = mpsc::channel();
        *lock(&self.heard) = Some(sender);
        let read = self.convert_heard(target, &heard);
        *lock(&self.heard) = None;
        read
    }

    fn convert_heard(
        &self,
        target: Atom,
        heard: &Receiver<Event>,
    ) -> Result<Option<(Atom, Vec<u8>)>, Error> {
        let (window, property) = (self.window, self.atoms.property);
        let conn = &self.conn;
        conn.delete_property(window, property).map_err(io_error)?;
        conn.convert_selection(window, self.atoms.clipboard, target, property, CURRENT_TIME)
            .map_err(io_error)?;
        conn.flush().map_err(io_error)?;
        let until = Instant::now() + ANSWER;
        let next = || {
            heard
                .recv_timeout(until.saturating_duration_since(Instant::now()))
                .map_err(|_| io_error("the app holding the clipboard did not answer within 2 s"))
        };
        loop {
            if let Event::SelectionNotify(notify) = next()?
                && notify.requestor == window
                && notify.target == target
            {
                if notify.property == NONE {
                    return Ok(None);
                }
                break;
            }
        }
        let first = self.take(property)?;
        if first.0 != self.atoms.incr {
            return Ok(Some(first));
        }
        // INCR: the owner writes a chunk each time the property is deleted, then an empty one.
        let mut bytes = Vec::new();
        let mut kind = NONE;
        loop {
            match next()? {
                Event::PropertyNotify(e)
                    if e.window == window
                        && e.atom == property
                        && e.state == Property::NEW_VALUE =>
                {
                    let (chunk_kind, chunk) = self.take(property)?;
                    if chunk.is_empty() {
                        return Ok(Some((kind, bytes)));
                    }
                    kind = chunk_kind;
                    bytes.extend_from_slice(&chunk);
                }
                _ => {}
            }
        }
    }

    /// Read and delete the property: its type and bytes.
    fn take(&self, property: Atom) -> Result<(Atom, Vec<u8>), Error> {
        let reply = self
            .conn
            .get_property(true, self.window, property, AtomEnum::ANY, 0, u32::MAX / 4)
            .map_err(io_error)?
            .reply()
            .map_err(io_error)?;
        Ok((reply.type_, reply.value))
    }

    /// What the selection offers, and its marks, from its targets.
    fn offer(&self) -> Result<Offer, Error> {
        if let Some(owned) = lock(&self.owned).clone() {
            return Ok(classify(offered(owned.marks)));
        }
        if self.owner()? == NONE {
            return Ok(Offer::default());
        }
        let Some((_, bytes)) = self.convert(self.atoms.targets)? else {
            return Ok(Offer::default());
        };
        let atoms = bytes
            .as_chunks::<4>()
            .0
            .iter()
            .map(|b| u32::from_ne_bytes(*b));
        Ok(classify(atoms.filter_map(|atom| self.atoms.name(atom))))
    }
}

impl Clipboard for X11Clipboard {
    fn state(&self) -> Result<State, Error> {
        let shared = &self.shared;
        let mut tries = 0;
        loop {
            let count = shared.counter.get();
            let cached = *lock(&shared.cache);
            let offer = match cached {
                Some((at, offer)) if at == count => offer,
                _ => {
                    let found = shared.offer()?;
                    tries += 1;
                    if shared.counter.get() != count && tries < STATE_TRIES {
                        continue;
                    }
                    *lock(&shared.cache) = Some((count, found));
                    found
                }
            };
            return Ok(State {
                count,
                has_text: offer.text,
                has_files: offer.files,
                has_image: offer.image,
                marks: offer.marks,
            });
        }
    }

    fn read_text(&self) -> Result<Option<String>, Error> {
        let shared = &self.shared;
        if let Some(owned) = lock(&shared.owned).clone() {
            return Ok(Some(owned.text.to_string()));
        }
        if shared.owner()? == NONE {
            return Ok(None);
        }
        for name in ["UTF8_STRING", "text/plain;charset=utf-8", "STRING"] {
            let Some(atom) = shared.atoms.atom(name) else {
                continue;
            };
            if let Some((_, bytes)) = shared.convert(atom)? {
                return Ok(Some(decode(name, &bytes)));
            }
        }
        Ok(None)
    }

    fn save(&self) -> Result<Saved, Error> {
        plain(self.shared.offer()?)?;
        save_text(self)
    }

    fn read_files(&self) -> Result<Option<Vec<PathBuf>>, Error> {
        Err(text_only("files"))
    }

    fn read_image(&self) -> Result<Option<Picture>, Error> {
        Err(text_only("pictures"))
    }

    fn write_text(&self, text: &str, marks: Marks) -> Result<(), Error> {
        check_text(text)?;
        let shared = &self.shared;
        if text.len() > shared.most {
            return Err(io_error(format!(
                "the X clipboard takes at most {} bytes of text in one piece",
                shared.most
            )));
        }
        let from = shared.counter.get();
        *lock(&shared.owned) = Some(Owned {
            text: Arc::from(text),
            marks,
        });
        let conn = &shared.conn;
        conn.set_selection_owner(shared.window, shared.atoms.clipboard, CURRENT_TIME)
            .map_err(io_error)?;
        if shared.owner()? != shared.window {
            *lock(&shared.owned) = None;
            return Err(io_error("the X server did not give the desk the clipboard"));
        }
        shared.counter.wait_past(from);
        Ok(())
    }
}
