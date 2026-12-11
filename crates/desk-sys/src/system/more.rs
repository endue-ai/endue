//! What ED-05 adds to the system (ADR 0471): the radios, and the panes of the system's settings
//! where the person does what the system lets no app do (join a network, pair a device) or what it
//! offers no supported way to do.

use crate::{Error, ErrorCode};

/// Wi-Fi's power, and the network it is on when the system says.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Wifi {
    pub on: bool,
    /// Absent when on none, or when the system hides the name.
    pub network: Option<String>,
}

/// A paired Bluetooth device.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct BluetoothDevice {
    pub name: String,
    pub connected: bool,
}

/// Bluetooth's power and the paired devices.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Bluetooth {
    pub on: bool,
    pub devices: Vec<BluetoothDevice>,
}

/// A pane of the system's settings.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Pane {
    Wifi,
    Bluetooth,
    Displays,
    Focus,
}

/// `unsupported`: the system offers no supported way to do `what`; its pane is the way.
pub fn no_way<T>(what: &str) -> Result<T, Error> {
    Err(Error::new(
        ErrorCode::Unsupported,
        format!("{what} has no supported way on this computer; its settings pane does it"),
    ))
}
