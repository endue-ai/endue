//! The driver's connections, each opened on first use and kept: the session bus, the
//! accessibility bus behind it, the RemoteDesktop portal with its kept token, and the X display.

use std::sync::{Arc, MutexGuard};

use zbus::Connection;

use super::a11y::A11y;
use super::remote::Remote;
use super::x11::X11;
use super::{Linux, bus, token};
use crate::Error;

#[derive(Default)]
pub(super) struct Parts {
    pub(super) dbus: Option<Connection>,
    pub(super) a11y: Option<Arc<A11y>>,
    pub(super) remote: Option<Arc<Remote>>,
    pub(super) x11: Option<Arc<X11>>,
}

impl Linux {
    pub(super) fn parts(&self) -> MutexGuard<'_, Parts> {
        self.parts.lock().unwrap_or_else(|e| e.into_inner())
    }

    pub(super) fn dbus(&self) -> Result<Connection, Error> {
        self.graphical()?;
        let mut parts = self.parts();
        if let Some(connection) = &parts.dbus {
            return Ok(connection.clone());
        }
        let connection = bus::session()?;
        parts.dbus = Some(connection.clone());
        Ok(connection)
    }

    pub(super) fn a11y(&self) -> Result<Arc<A11y>, Error> {
        let connection = self.dbus()?;
        let mut parts = self.parts();
        Ok(parts
            .a11y
            .get_or_insert_with(|| Arc::new(A11y::new(connection)))
            .clone())
    }

    pub(super) fn remote(&self) -> Result<Arc<Remote>, Error> {
        let connection = self.dbus()?;
        let mut parts = self.parts();
        Ok(parts
            .remote
            .get_or_insert_with(|| Arc::new(Remote::new(connection, token::TokenStore::desk())))
            .clone())
    }

    pub(super) fn x11(&self) -> Result<Arc<X11>, Error> {
        self.graphical()?;
        if let Some(x11) = &self.parts().x11 {
            return Ok(x11.clone());
        }
        let x11 = Arc::new(X11::connect()?);
        self.parts().x11 = Some(x11.clone());
        Ok(x11)
    }
}
