//! What Eris learns of a person from what they say to her, by a model on this computer (ADR 1008). The
//! model answers small questions as JSON: what a line says of the person that lasts (`learn`), whether
//! what it wrote holds at a second look (`holds`), and how a new note goes with one that is there
//! (`meet`). What it answers is not taken for true: a fact has to rest on words the person said
//! (`grounds`), and only a model that passed the exam (`exam`) may write at all. Nothing here keeps
//! anything or knows when to run; desk-core does.

mod asks;
mod exam;
mod grounds;
mod holds;
mod learn;
mod mark;
mod meet;
mod numbers;
mod said;
mod script;
mod text;
mod wants;
mod whose;

pub use asks::{Asks, NoAnswer, Question};
pub use exam::{Exam, Grade, Mark, Report};
pub use grounds::Learned;
pub use learn::learn;
pub use mark::mark;
pub use meet::{Meets, meet};
pub use said::readable;
