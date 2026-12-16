//! desk-overlay: what Eris draws over other apps (ADR 0635).
//!
//! The shell puts a transparent window that takes no clicks and no focus over each display that has
//! something on it. This crate says what each one draws: hands-free numbers over what can be
//! pressed and over the grid's cells (`voice.numbers`), a ring with a one-line caption round
//! what she points at (`computer.point`), and her hand on the pointer while she operates the
//! computer ([`Follow`], ADR 0785). [`plan`] lays the marks out per display in its own points;
//! [`scene`] builds a display's plan as a desk-compositor [`Scene`](desk_compositor::Scene) in its
//! pixels, in the [`Look`] the theme's tokens give, on a clear background.

mod follow;
mod layout;
mod look;
mod marks;
mod scene;

pub use follow::{Doing, Follow, LOOK, STAYS, name_of};
pub use layout::{Badge, Handed, Plan, Ringed, plan};
pub use look::{Look, contrast};
pub use marks::{Display, Frame, Hand, Marks, Ring, Tag};
pub use scene::scene;
