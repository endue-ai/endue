//! The runtime's edits on the window manager (#83, `edits.rs`): a batch the runtime numbered is
//! applied in order to the desk, and the desk is published whole once, with the answers. A gesture
//! whose window an edit took away is cancelled, and what waited for a window an edit brought runs.

use serde_json::Value;

use crate::edits::{Edit, apply};

use super::publish::Answered;
use super::wm::{Out, Wm};

impl Wm {
    /// Apply the runtime's batch `seq` of `edits`; what that calls for.
    pub fn edit(&mut self, seq: u64, edits: &[Edit]) -> Vec<Out> {
        let values = edits.iter().map(|edit| self.apply(edit)).collect();
        self.edited(seq, values)
    }

    /// The same from the batch as the page sent it: an edit that does not read as one changes
    /// nothing and answers null, and the rest still apply, so the runtime hears the batch settle.
    pub fn edit_json(&mut self, seq: u64, edits: &[Value]) -> Vec<Out> {
        let values = edits
            .iter()
            .map(
                |value| match serde_json::from_value::<Edit>(value.clone()) {
                    Ok(edit) => self.apply(&edit),
                    Err(_) => Value::Null,
                },
            )
            .collect();
        self.edited(seq, values)
    }

    /// Apply one edit. The window it opens where the desk chooses has its title bar within reach.
    fn apply(&mut self, edit: &Edit) -> Value {
        let placed = match edit {
            Edit::Open { placement, .. } if placement.is_some() => None,
            Edit::Open { .. } | Edit::OpenView { .. } | Edit::NewWindow => {
                Some(self.drawn.ids_on_desktops())
            }
            // A window put away comes back where it was.
            Edit::ShowApp { .. } | Edit::BringBack { .. } => Some(self.drawn.window_ids()),
            _ => None,
        };
        let value = apply(&mut self.drawn, &mut self.kept, edit, self.screen);
        if let (Some(placed), Some(id)) = (placed, self.drawn.focused.clone())
            && !placed.contains(&id)
        {
            // In reach where the zoom draws the canvas (ADR 0550).
            let (screen, edges) = self.in_units(self.zoom());
            self.drawn.opened_in_reach(&id, screen, &edges);
        }
        value
    }

    fn edited(&mut self, seq: u64, values: Vec<Value>) -> Vec<Out> {
        let mut out = Vec::new();
        let gone = (self.gesture.as_ref())
            .and_then(|g| g.window_id().map(str::to_owned))
            .is_some_and(|id| self.drawn.window(&id).is_none());
        if gone {
            out.extend(self.cancel_gesture());
        }
        out.push(self.publish(Some(Answered { seq, values })));
        out.extend(self.retry());
        out.push(Out::Redraw);
        out
    }
}
