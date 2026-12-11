//! Who watches a run of agents.ask besides its callers: the core, which keeps it as a run item
//! (#868). The watch hears the run as it starts, each step, a question the agent asks the person and
//! its end, in order, while the runs are locked.

use std::sync::Arc;

use desk_bridge::LocalAgentRun;

/// What happened to a run.
pub(crate) enum Seen<'a> {
    Started,
    /// A step of the program's output (text, a tool, its session).
    Step,
    /// The agent asked the person this.
    Asked(&'a str),
    /// It ended: done, failed or stopped.
    Ended,
}

/// The watch of one run.
pub(crate) type RunWatch = Arc<dyn Fn(&LocalAgentRun, Seen<'_>) + Send + Sync>;
