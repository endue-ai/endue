//! Acceptance tests of ADR 0985: a line that asks for one small act in everyday words is done with no
//! turn of the brain and no model. What is done by hand in another app is Eris's act there (`acts`);
//! what the whole computer does is the person's own (`own`); and a line that may mean more than its
//! words, or whose act came to nothing, is the brain's, which is told what was tried (`handed`).
//! brain-echo is the brain: it answers with the line it heard.

mod common;
mod quick_desk;
mod support;

#[path = "everyday_line/acts.rs"]
mod acts;
#[path = "press_line/desk.rs"]
mod desk;
#[path = "everyday_line/gone.rs"]
mod gone;
#[path = "everyday_line/handed.rs"]
mod handed;
#[path = "everyday_line/own.rs"]
mod own;
#[path = "everyday_line/rig.rs"]
mod rig;
