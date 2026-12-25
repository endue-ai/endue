//! Acceptance tests of ADR 0992: a line that asks for several things, each of which the desk does by
//! itself, is done from end to end with no turn of the brain. They are done in their order, each where
//! the line means it (`acts`), and what is opened first is waited for (`opened`). A stop and a no end
//! it there (`ended`). A line that is not sure from end to end is the brain's, and nothing of it is
//! done; where something comes to nothing on the way the brain is told what is done already (`handed`).

mod common;
mod page_desk;
mod quick_desk;
mod support;

#[path = "several_line/acts.rs"]
mod acts;
#[path = "press_line/desk.rs"]
mod desk;
#[path = "several_line/ended.rs"]
mod ended;
#[path = "several_line/handed.rs"]
mod handed;
#[path = "several_line/opened.rs"]
mod opened;
#[path = "several_line/rig.rs"]
mod rig;
