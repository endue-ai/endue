//! The atoms the X11 clipboard speaks, interned once per connection.

use x11rb::protocol::xproto::{Atom, ConnectionExt as _};
use x11rb::rust_connection::RustConnection;

use super::super::linux::{HINT, TEXT_TARGETS, io_error};
use crate::Error;

/// The atoms the clipboard speaks; `names` pairs each target the desk knows with its atom.
pub(super) struct Atoms {
    pub clipboard: Atom,
    pub targets: Atom,
    pub incr: Atom,
    pub property: Atom,
    names: Vec<(Atom, &'static str)>,
}

impl Atoms {
    pub fn intern(conn: &RustConnection) -> Result<Self, Error> {
        let atom = |name: &str| -> Result<Atom, Error> {
            Ok(conn
                .intern_atom(false, name.as_bytes())
                .map_err(io_error)?
                .reply()
                .map_err(io_error)?
                .atom)
        };
        let mut names = Vec::new();
        for name in TEXT_TARGETS.iter().copied().chain([HINT]) {
            names.push((atom(name)?, name));
        }
        Ok(Self {
            clipboard: atom("CLIPBOARD")?,
            targets: atom("TARGETS")?,
            incr: atom("INCR")?,
            property: atom("DESK_CLIPBOARD")?,
            names,
        })
    }

    pub fn name(&self, atom: Atom) -> Option<&'static str> {
        self.names.iter().find(|(a, _)| *a == atom).map(|(_, n)| *n)
    }

    pub fn atom(&self, name: &str) -> Option<Atom> {
        self.names.iter().find(|(_, n)| *n == name).map(|(a, _)| *a)
    }
}
