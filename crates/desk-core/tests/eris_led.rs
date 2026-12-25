//! Where an act of hers led is told with its answer (ADR 0996): the window its app shows by then
//! (`windows`) and, in a browser, the page, once that has come and stands still (`pages`). What is kept out
//! of a line's words is kept out of it, and nothing is read for an act that leads nowhere (`kept`).

mod closing_desk;
mod common;
mod fan_brain;
mod page_desk;
mod quick_desk;
mod support;

#[path = "eris_led/kept.rs"]
mod kept;
#[path = "eris_led/pages.rs"]
mod pages;
#[path = "eris_led/rig.rs"]
mod rig;
#[path = "eris_led/windows.rs"]
mod windows;
