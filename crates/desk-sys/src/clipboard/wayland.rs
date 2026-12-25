//! The Wayland clipboard: wlroots' data-control protocol (`zwlr_data_control_manager_v1`), which
//! wlroots compositors (Sway, Hyprland) and KWin offer to a client without a focused window. GNOME
//! does not offer it; `linux::os` then falls back to X11 through Xwayland.
//!
//! A thread (`desk-clipboard-wayland`) dispatches the device's events: each `selection` is a new
//! count and carries the offer's MIME types, so `state` reads no text; it also writes the desk's
//! own copy to whoever asks its source. A read asks the offer for its text over a pipe and waits
//! at most two seconds for the app that holds it.

use std::collections::HashMap;
use std::fs::File;
use std::io::{Read, Write};
use std::os::fd::AsFd;
use std::path::PathBuf;
use std::sync::mpsc;
use std::sync::{Arc, Mutex};
use std::thread;

use wayland_client::backend::ObjectId;
use wayland_client::globals::{GlobalListContents, registry_queue_init};
use wayland_client::protocol::{wl_registry::WlRegistry, wl_seat::WlSeat};
use wayland_client::{Connection, Dispatch, Proxy, QueueHandle, event_created_child};
use wayland_protocols_wlr::data_control::v1::client::zwlr_data_control_device_v1::{
    self as device, ZwlrDataControlDeviceV1,
};
use wayland_protocols_wlr::data_control::v1::client::zwlr_data_control_manager_v1::ZwlrDataControlManagerV1;
use wayland_protocols_wlr::data_control::v1::client::zwlr_data_control_offer_v1::{
    self as offer, ZwlrDataControlOfferV1,
};
use wayland_protocols_wlr::data_control::v1::client::zwlr_data_control_source_v1::{
    self as source, ZwlrDataControlSourceV1,
};

use super::linux::{
    ANSWER, Counter, Offer, Owned, TEXT_TARGETS, classify, decode, io_error, lock, offered, plain,
    text_only,
};
use super::{Clipboard, Marks, Picture, Saved, State, check_text, save_text};
use crate::Error;

struct Shared {
    conn: Connection,
    manager: ZwlrDataControlManagerV1,
    device: ZwlrDataControlDeviceV1,
    queue: QueueHandle<Worker>,
    counter: Counter,
    /// The selection's offer and its MIME types; `None` while the clipboard is empty.
    selection: Mutex<Option<(ZwlrDataControlOfferV1, Vec<String>)>>,
    /// The desk's own copy and the source that serves it.
    owned: Mutex<Option<(ZwlrDataControlSourceV1, Owned)>>,
}

/// The dispatching thread's state: the MIME types of offers not yet the selection.
struct Worker {
    shared: Arc<Shared>,
    pending: HashMap<ObjectId, Vec<String>>,
}

pub(super) struct WaylandClipboard {
    shared: Arc<Shared>,
}

impl WaylandClipboard {
    pub(super) fn connect() -> Result<Self, Error> {
        let conn = Connection::connect_to_env().map_err(io_error)?;
        let (globals, mut queue) = registry_queue_init::<Worker>(&conn).map_err(io_error)?;
        let handle = queue.handle();
        let seat: WlSeat = globals.bind(&handle, 1..=1, ()).map_err(io_error)?;
        let manager: ZwlrDataControlManagerV1 = globals
            .bind(&handle, 1..=1, ())
            .map_err(|err| io_error(format!("no data-control protocol here ({err})")))?;
        let device = manager.get_data_device(&seat, &handle, ());
        let shared = Arc::new(Shared {
            conn,
            manager,
            device,
            queue: handle,
            counter: Counter::default(),
            selection: Mutex::new(None),
            owned: Mutex::new(None),
        });
        let mut worker = Worker {
            shared: Arc::clone(&shared),
            pending: HashMap::new(),
        };
        // The first selection arrives before this returns.
        queue.roundtrip(&mut worker).map_err(io_error)?;
        thread::Builder::new()
            .name("desk-clipboard-wayland".to_owned())
            .spawn(move || while queue.blocking_dispatch(&mut worker).is_ok() {})
            .map_err(io_error)?;
        Ok(Self { shared })
    }
}

impl Clipboard for WaylandClipboard {
    fn state(&self) -> Result<State, Error> {
        let shared = &self.shared;
        let selection = lock(&shared.selection);
        // The count moves under the same lock the selection does.
        let count = shared.counter.get();
        let offer = match selection.as_ref() {
            Some((_, types)) => classify(types.iter().map(String::as_str)),
            None => Offer::default(),
        };
        Ok(State {
            count,
            has_text: offer.text,
            has_files: offer.files,
            has_image: offer.image,
            marks: offer.marks,
        })
    }

    fn read_text(&self) -> Result<Option<String>, Error> {
        let shared = &self.shared;
        if let Some((_, owned)) = lock(&shared.owned).as_ref() {
            return Ok(Some(owned.text.to_string()));
        }
        let Some((offer, types)) = lock(&shared.selection).clone() else {
            return Ok(None);
        };
        let Some(kind) = TEXT_TARGETS
            .iter()
            .find(|kind| types.iter().any(|t| t == *kind))
        else {
            return Ok(None);
        };
        let (mut reader, writer) = std::io::pipe().map_err(io_error)?;
        offer.receive((*kind).to_owned(), writer.as_fd());
        shared.conn.flush().map_err(io_error)?;
        drop(writer);
        let (sender, read) = mpsc::channel();
        thread::Builder::new()
            .name("desk-clipboard-read".to_owned())
            .spawn(move || {
                let mut bytes = Vec::new();
                let _ = sender.send(reader.read_to_end(&mut bytes).map(|_| bytes));
            })
            .map_err(io_error)?;
        let bytes = read
            .recv_timeout(ANSWER)
            .map_err(|_| io_error("the app holding the clipboard did not answer within 2 s"))?
            .map_err(io_error)?;
        Ok(Some(decode(kind, &bytes)))
    }

    fn save(&self) -> Result<Saved, Error> {
        let offered = lock(&self.shared.selection).clone();
        let types = offered.map(|(_, types)| types).unwrap_or_default();
        plain(classify(types.iter().map(String::as_str)))?;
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
        let source = shared.manager.create_data_source(&shared.queue, ());
        for kind in offered(marks) {
            source.offer(kind.to_owned());
        }
        let owned = Owned {
            text: Arc::from(text),
            marks,
        };
        let from = shared.counter.get();
        if let Some((old, _)) = lock(&shared.owned).replace((source.clone(), owned)) {
            old.destroy();
        }
        shared.device.set_selection(Some(&source));
        shared.conn.flush().map_err(io_error)?;
        shared.counter.wait_past(from);
        Ok(())
    }
}

impl Dispatch<WlRegistry, GlobalListContents> for Worker {
    fn event(
        _: &mut Self,
        _: &WlRegistry,
        _: <WlRegistry as Proxy>::Event,
        _: &GlobalListContents,
        _: &Connection,
        _: &QueueHandle<Self>,
    ) {
    }
}

impl Dispatch<WlSeat, ()> for Worker {
    fn event(
        _: &mut Self,
        _: &WlSeat,
        _: <WlSeat as Proxy>::Event,
        _: &(),
        _: &Connection,
        _: &QueueHandle<Self>,
    ) {
    }
}

impl Dispatch<ZwlrDataControlManagerV1, ()> for Worker {
    fn event(
        _: &mut Self,
        _: &ZwlrDataControlManagerV1,
        _: <ZwlrDataControlManagerV1 as Proxy>::Event,
        _: &(),
        _: &Connection,
        _: &QueueHandle<Self>,
    ) {
    }
}

impl Dispatch<ZwlrDataControlDeviceV1, ()> for Worker {
    fn event(
        worker: &mut Self,
        _: &ZwlrDataControlDeviceV1,
        event: device::Event,
        _: &(),
        _: &Connection,
        _: &QueueHandle<Self>,
    ) {
        match event {
            device::Event::DataOffer { id } => {
                worker.pending.insert(id.id(), Vec::new());
            }
            device::Event::Selection { id } => {
                let shared = &worker.shared;
                let next = id.map(|offer| {
                    let types = worker.pending.remove(&offer.id()).unwrap_or_default();
                    (offer, types)
                });
                let mut selection = lock(&shared.selection);
                if let Some((old, _)) = std::mem::replace(&mut *selection, next) {
                    old.destroy();
                }
                shared.counter.advance();
            }
            device::Event::PrimarySelection { id: Some(offer) } => {
                worker.pending.remove(&offer.id());
                offer.destroy();
            }
            _ => {}
        }
    }

    event_created_child!(Worker, ZwlrDataControlDeviceV1, [
        device::EVT_DATA_OFFER_OPCODE => (ZwlrDataControlOfferV1, ()),
    ]);
}

impl Dispatch<ZwlrDataControlOfferV1, ()> for Worker {
    fn event(
        worker: &mut Self,
        offer: &ZwlrDataControlOfferV1,
        event: offer::Event,
        _: &(),
        _: &Connection,
        _: &QueueHandle<Self>,
    ) {
        if let offer::Event::Offer { mime_type } = event {
            worker
                .pending
                .entry(offer.id())
                .or_default()
                .push(mime_type);
        }
    }
}

impl Dispatch<ZwlrDataControlSourceV1, ()> for Worker {
    fn event(
        worker: &mut Self,
        source: &ZwlrDataControlSourceV1,
        event: source::Event,
        _: &(),
        _: &Connection,
        _: &QueueHandle<Self>,
    ) {
        let mut owned = lock(&worker.shared.owned);
        let ours = owned.as_ref().is_some_and(|(served, _)| served == source);
        match event {
            source::Event::Send { mime_type, fd } => {
                let copy = owned.as_ref().filter(|_| ours);
                let Some(bytes) = copy.and_then(|(_, owned)| owned.bytes(&mime_type)) else {
                    return;
                };
                // A slow reader must not hold up the clipboard's other events.
                let _ = thread::Builder::new()
                    .name("desk-clipboard-send".to_owned())
                    .spawn(move || {
                        let _ = File::from(fd).write_all(&bytes);
                    });
            }
            source::Event::Cancelled => {
                if ours {
                    *owned = None;
                }
                source.destroy();
            }
            _ => {}
        }
    }
}
