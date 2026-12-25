//! Acceptance tests of ADR 0999: while the person is at the desk, a line that asks for something of the
//! desk's own windows is done with no turn of the brain and no model, in the window it names or in the
//! one in use (`acts`), also in a line of several things (`several`) and where the decision model says
//! what it asks for (`decided`). The person's agents open and close by it too (`agents`, ADR 1001). What
//! there is nothing to act on for is told at once, and what came of an act by what the desk answers
//! (`told`). A line that may mean more than its words, or another window, is the brain's (`handed`).
//! brain-echo is the brain: it answers with the line it heard.

mod common;
mod page_desk;
mod quick_desk;
mod support;

#[path = "desk_line/acts.rs"]
mod acts;
#[path = "desk_line/agents.rs"]
mod agents;
#[path = "desk_line/decided.rs"]
mod decided;
#[path = "press_line/desk.rs"]
mod desk;
#[path = "desk_line/handed.rs"]
mod handed;
#[path = "desk_line/rig.rs"]
mod rig;
#[path = "desk_line/several.rs"]
mod several;
#[path = "desk_line/told.rs"]
mod told;
