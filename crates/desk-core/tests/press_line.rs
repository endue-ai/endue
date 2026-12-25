//! Acceptance tests of ADR 0977: a line that only presses something is found by its name and pressed
//! with no turn of the brain, as Eris's act and not the person's (`made`); one that comes to nothing
//! is the brain's, which is told what was tried and what the window shows, and the decision model
//! says what the grammar does not read (`handed`). brain-echo is the brain: it answers with the line
//! it heard.

mod common;
mod quick_desk;
mod support;

#[path = "press_line/desk.rs"]
mod desk;
#[path = "press_line/handed.rs"]
mod handed;
#[path = "press_line/made.rs"]
mod made;
