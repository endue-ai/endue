//! What the desk's threads pass each other a frame with (#925), free of the GPU and the engine, so
//! the model checker (`just test-loom`) runs it in every order its threads can: the queue from the
//! thread that lays frames out to the one that draws them (`Queue`), and the set of what was let go
//! but a frame may still draw (`Retired`). And the locks a process takes one under another, in one
//! order (`Ranked`).

mod queue;
mod ranked;
mod retired;
mod sync;

pub use queue::{Frame, Queue};
pub use ranked::{Guard, Rank, Ranked};
pub use retired::Retired;
