//! desk-overlay: what Eris draws over other apps (ADR 0635).
//!
//! The shell puts a transparent window that takes no clicks and no focus over each display that has
//! something on it. This crate says what each one draws: hands-free numbers over what can be
//! pressed and over the grid's cells (`voice.numbers`), a ring with a one-line caption round
//! what she points at (`computer.point`), the teaching marks that stay until they are cleared, each
//! step numbered with an arrow from the one before (ADR 0787), the small soft light that stands for
//! the pointer while an agent operates the computer and goes along with the windows it works on
//! ([`Follow`], ADR 0925, ADR 0970), and her threads to windows
//! outside the desk with their rims ([`Strand`], ADR 0790) and the ticks in their margins ([`Tick`],
//! ADR 0792). [`Motion`] moves the light and the threads from one plan to the next (ADR 0953). [`plan`] lays the marks out per display in its own points; [`scene`] builds a display's
//! plan as a desk-compositor [`Scene`](desk_compositor::Scene) in its pixels, in the [`Look`] the
//! theme's tokens give, on a clear background.

mod follow;
pub mod glide;
mod layout;
mod light;
mod look;
mod marks;
mod motion;
mod scene;
mod seen;
mod size;
mod steps;
mod strands;
mod ticks;
mod way;

pub use follow::{BRINGS, Doing, Follow, LOOK, OFF, Read, SEEN, STAYS, name_of};
pub use layout::{Badge, Handed, LIGHT, Plan, RESTING, Ringed, STEP, Spark, Strung, plan};
pub use look::{Look, contrast, deeper};
pub use marks::{Display, Frame, Hand, KEPT, Marks, Ring, Step, Tag};
pub use motion::Motion;
pub use scene::scene;
pub use seen::{Seen, Target, covers, find};
pub use steps::arrows;
pub use strands::{
    BEAD, BEND, Drawn, GLOW, Hue, RIM, RIM_LINE, SPACING, Strand, WIDE_GLOW, drawn, foot, nearest,
    sides,
};
pub use ticks::{LEAST, MARGIN, Region, SPOT, TICK, Tick, ticks};
pub use way::Way;
