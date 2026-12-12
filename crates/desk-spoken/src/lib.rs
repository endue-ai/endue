//! What a heard line means (ADR 0442). A line that fits the command grammar becomes a
//! [`Command`] at once, with no model; a verb goes down its app's connector [`Ladder`] of
//! deterministic paths; every act has a [`Tier`] this crate decides; and only a line the grammar
//! does not cover is handed to Eris. This crate knows no OS: callers hear, act and draw.

mod builtin;
mod command;
mod connector;
mod grammar;
mod keys;
mod numbers;
mod outcome;
mod pick;
mod route;
mod skeleton;
mod soften;
mod text;
mod tier;
mod unsure;
mod yes_no;

pub use builtin::builtin;
pub use command::{Amount, AppRef, Command, Dir, FixOp, Lang, ListenOp, SystemOp, WindowOp};
pub use connector::{Connector, ConnectorError, Connectors, Ladder, Path, Resolution, Then};
pub use grammar::{App, Context, Parsed, parse, phrases};
pub use keys::chord;
pub use numbers::number;
pub use outcome::{Mark, Outcome, Shown, shown};
pub use route::{Answer, Learned, Mode, Route, Router, TeachError, expand};
pub use tier::{Facts, Tier, press_tier, tier, tier_all, verb_tier};
pub use skeleton::skeleton;
pub use unsure::{Choice, MAX_CHOICES, Question, closest_word, corrected, name_spots, replaced};
