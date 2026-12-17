//! Step two: what sends a line to the brain at once, before any model is asked (ADR 0462). A line
//! for another brain than endue AI's is asked about only when the person lets it be (ADR 0805).

use crate::read::Reason;

/// The longest line the decision model is asked about.
pub const MOST_CHARS: usize = 500;

/// What the desk knows when the line comes.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Facts {
    pub signed_in: bool,
    pub online: bool,
    /// The brain turns go to is endue AI's.
    pub endue_brain: bool,
    /// The person lets the decision model on endue AI be asked while another brain answers
    /// (`brain.endue-decisions`, ADR 0805); never under `brain.local-only`.
    pub endue_decisions: bool,
    /// The account acknowledged endue AI's notice; `false` once the relay answered `notice`.
    pub noticed: bool,
    /// The person handed files or pictures with the line.
    pub attached: bool,
}

/// Why `line` goes to the brain without asking the decision model, or `None` to ask it.
pub fn rules(line: &str, facts: Facts) -> Option<Reason> {
    if line.chars().count() > MOST_CHARS {
        return Some(Reason::Long);
    }
    if facts.attached {
        return Some(Reason::Attached);
    }
    if !facts.signed_in {
        return Some(Reason::SignedOut);
    }
    if !facts.online {
        return Some(Reason::Offline);
    }
    if !facts.endue_brain && !facts.endue_decisions {
        return Some(Reason::OtherBrain);
    }
    if !facts.noticed {
        return Some(Reason::Notice);
    }
    None
}
