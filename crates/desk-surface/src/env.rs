//! The environment a native app's process starts with (`specs/surface/v0/native.md`): the desk
//! that starts it and the app that reads it name the same variables from here.

/// The app's id.
pub const APP_ID: &str = desk_env::DESK_APP_ID.name();

/// Unix: the file descriptor of the surface connection, a stream socket the process inherited.
pub const SURFACE_FD: &str = desk_env::DESK_SURFACE_FD.name();

/// Unix: the file descriptor of the bridge connection (the wire of `desk.sock`).
pub const BRIDGE_FD: &str = desk_env::DESK_BRIDGE_FD.name();

/// macOS: the bootstrap name of the desk's port for the process's Mach send rights.
pub const MACH_SERVICE: &str = desk_env::DESK_SURFACE_MACH_SERVICE.name();

/// The longest line either side writes on the surface connection, `\n` included.
pub const MOST_LINE: usize = 1 << 20;
