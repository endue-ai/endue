//! The desk socket (ADR 0030): the desk CLI and the person's scripts reach this desk as the caller
//! `cli` over a Unix socket in the data folder that only the same OS user can open.

use std::io;
use std::sync::{Arc, Mutex};

use desk_core::Core;
use desk_ipc::{CALLER, Listener};

use crate::report::Channel;

/// Keeps the socket served for the life of the app; dropping it removes the socket file.
pub struct Serving(#[allow(dead_code)] pub Mutex<Option<Listener>>);

/// Grant `cli` what ADR 0030 lists, then serve the socket. When it cannot be served (another desk
/// serves it, Windows) the reason is logged in one line and the desk runs on without it.
pub fn serve(core: &Arc<Core>) -> Serving {
    for permission in desk_ipc::grants() {
        core.grant(CALLER, permission);
    }
    let Some(path) = desk_ipc::socket_path() else {
        let said = "no data folder for the app socket; the endue CLI cannot reach the app";
        Channel::Boot.warn(said).say();
        return Serving(Mutex::new(None));
    };
    let listener = match Listener::bind(&path, Arc::clone(core)) {
        Ok(listener) => {
            let said = format!("the endue CLI reaches the app at {}", path.display());
            Channel::Boot.info(said).say();
            Some(listener)
        }
        Err(why) if why.kind() == io::ErrorKind::Unsupported => {
            Channel::Boot.warn(why.to_string()).say();
            None
        }
        Err(why) => {
            let said = format!("no app socket ({why}); the endue CLI cannot reach the app");
            Channel::Boot.warn(said).say();
            None
        }
    };
    Serving(Mutex::new(listener))
}
