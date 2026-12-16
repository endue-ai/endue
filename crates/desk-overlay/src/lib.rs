//! desk-overlay: what Eris draws over other apps (ADR 0635).
//!
//! The shell puts a transparent window that takes no clicks and no focus over each display that has
//! something on it. This crate says what each one draws: hands-free numbers over what can be
//! pressed and over the grid's cells (`voice.numbers`), a ring with a one-line caption round
//! what she points at (`computer.point`), the teaching marks that stay until they are cleared, each
//! step numbered with an arrow from the one before (ADR 0787), and her hand on the pointer while
//! she operates the computer ([`Follow`], ADR 0785), and her threads to windows outside the desk
//! with their rims ([`Strand`], ADR 0790) and the ticks in their margins ([`Tick`], ADR 0792). [`plan`] lays the marks out per display in its own points;
//! [`scene`] builds a display's plan as a desk-compositor [`Scene`](desk_compositor::Scene) in its
//! pixels, in the [`Look`] the theme's tokens give, on a clear background.

mod follow;
mod layout;
mod look;
mod marks;
mod scene;
mod seen;
mod steps;
mod strands;
mod ticks;

pub use follow::{Doing, Follow, LOOK, STAYS, name_of};
pub use layout::{Badge, Handed, Plan, Ringed, STEP, Strung, plan};
pub use look::{Look, contrast};
pub use marks::{Display, Frame, Hand, KEPT, Marks, Ring, Tag};
pub use scene::scene;
pub use seen::{Seen, Target, covers, find};
pub use steps::arrows;
pub use strands::{BEAD, Drawn, Hue, RIM, RIM_LINE, SPACING, Strand, drawn, nearest, sides};
pub use ticks::{LEAST, MARGIN, Region, SPOT, TICK, Tick, ticks};
