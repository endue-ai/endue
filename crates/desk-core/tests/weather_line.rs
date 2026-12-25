//! Acceptance tests of ADR 1002: a line that asks for the weather and nothing else is told it with no turn
//! of the brain and no model (`told`): what the desk's command answers, with the place by its name in the
//! line or in the line's language. A line that only goes on from that ("내일은?") asks for it again (`next`).
//! A line that asks for more, and one that no forecast comes for, is the brain's (`handed`). brain-echo is
//! the brain: it answers with the line it heard.

mod common;
mod quick_desk;
mod support;

#[path = "press_line/desk.rs"]
mod desk;
#[path = "weather_line/handed.rs"]
mod handed;
#[path = "weather_line/next.rs"]
mod next;
#[path = "weather_line/rig.rs"]
mod rig;
#[path = "weather_line/told.rs"]
mod told;
