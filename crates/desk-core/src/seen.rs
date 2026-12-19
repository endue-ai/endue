//! What was on screen (ADR 0834): the reading side of the store desk-memory keeps
//! (`desk_memory::seen`). `kept_out` is what is never read (the desk, password managers, banks,
//! private browser windows, the person's list); `text` is a window's text from its accessibility
//! tree, never a secure field's; `pace` is when the window in front is read. `core_seen` runs it
//! and serves seen.* to the desk alone; `core_seen_show` takes the person back to a moment.

pub(crate) mod kept_out;
pub(crate) mod pace;
pub(crate) mod text;
