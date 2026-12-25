//! What a heard line means (ADR 0442). A line that fits the command grammar becomes a
//! [`Command`] at once, with no model; a verb goes down its app's connector [`Ladder`] of
//! deterministic paths; every act has a [`Tier`] this crate decides; and only a line the grammar
//! does not cover is handed to Eris. This crate knows no OS: callers hear, act and draw.

mod address;
mod agents;
mod apps;
mod asked;
mod builtin;
mod called;
mod command;
mod connector;
mod everyday;
mod grammar;
mod inside;
mod keys;
mod letters;
mod numbers;
mod opens;
mod outcome;
mod pick;
mod press;
mod risk;
mod route;
mod several;
mod sites;
mod skeleton;
mod soften;
mod text;
mod tier;
mod towns;
mod unsure;
mod visits;
mod weather;
mod within;
mod yes_no;

pub use agents::agents_named;
pub use apps::nicknamed;
pub use asked::answers;
pub use builtin::builtin;
pub use called::called;
pub use command::{
    Amount, AppRef, Click, Command, Dir, FixOp, Lang, ListenOp, Spot, SystemOp, WindowOp,
};
pub use connector::{Connector, ConnectorError, Connectors, Ladder, Path, Resolution, Then};
pub use everyday::{Everyday, everyday};
pub use grammar::{App, Context, Parsed, examples, parse, phrases};
pub use inside::apps_named;
pub use keys::chord;
pub use letters::{language_of, languages};
pub use numbers::number;
pub use opens::{Opening, Opens, opens};
pub use outcome::{Mark, Outcome, Shown, shown};
pub use press::{Press, Pressed, press};
pub use risk::Risk;
pub use route::{Answer, Learned, Mode, Route, Router, TeachError, expand};
pub use several::{Part, several};
pub use sites::named::{SiteNamed, site_named};
pub use skeleton::skeleton;
pub use tier::{Facts, Tier, press_tier, tier, tier_all, verb_tier};
pub use towns::{Town, town_in};
pub use unsure::{Choice, MAX_CHOICES, Question, closest_word, corrected, name_spots, replaced};
pub use visits::{Visit, visit};
pub use weather::{Place, Weather, weather};
