//! A line that asks for the weather and nothing else is answered with no model (ADR 1002): "오늘 날씨 알려
//! 줘", "부산 주말 날씨 어때?". desk-spoken reads it and knows where the towns are, so no word of it goes
//! anywhere, and the desk's own command answers a sentence from the forecast. "내일은?" asks for the weather
//! only right after she told it. Where no forecast comes the line is her brain's, which may find one
//! elsewhere.

use std::sync::Mutex;
use std::time::{Duration, Instant};

use desk_intent::{Pick, Reason};
use desk_spoken::{Lang, Place, Weather, town_in, weather};
use serde_json::{Map, Value, json};

use crate::core_doing::{Doing, Went};
use crate::core_quick_run::End;
use crate::core_wish::Wish;
use crate::handler::Core;
use crate::sync::lock;

/// The step's key, and the runtime's command.
pub(crate) const WEATHER: &str = "desk.weather";
const TELL: &str = "desk.weather.tell";
/// Where the command leaves the name of the place open: here is where each town's names are known.
const PLACE: &str = "{place}";
/// How long after she told the weather a line may go on from it.
const FRESH: Duration = Duration::from_secs(10 * 60);

/// The weather she told last: what she said, what it was asked of, and when.
#[derive(Default)]
pub(crate) struct Told(Mutex<Option<(String, Weather, Instant)>>);

impl Core {
    /// What `line` asks of the weather, if that is all it asks for, `desk` being the language the desk
    /// speaks. A day or a place that it leaves out while it goes on from her last answer is that one's.
    pub(crate) fn weather_wish(&self, line: &str, desk: Lang) -> Option<Wish> {
        let asked = weather(line, desk)?;
        if asked.plain {
            return Some(Wish::Weather(asked));
        }
        let told = lock(&self.quick.weather.0).clone();
        let (said, before, _) = told.filter(|(_, _, at)| at.elapsed() < FRESH)?;
        let conversations = lock(&self.conversations);
        // In a line of several things she may have said more ahead of it.
        let last = conversations.said_last();
        last.is_some_and(|last| last.ends_with(&said)).then(|| {
            Wish::Weather(Weather {
                day: asked.day.or(before.day),
                place: asked.place.or(before.place),
                ..asked
            })
        })
    }

    /// Tell the weather that is `asked` for: what she says of it, or why the line is her brain's.
    pub(crate) fn tell_weather(
        &self,
        doing: &mut Doing<'_>,
        asked: &Weather,
    ) -> Result<Went, Reason> {
        self.command(TELL).ok_or(Reason::Missing("command"))?;
        let (ran, output, end) = self.run_shown(doing, &pick(asked));
        if self.turn_stops.stopped(doing.turn) {
            return Ok(Went::Stopped);
        }
        let said = output["said"].as_str().filter(|_| end == End::Ran);
        let Some(said) = said.map(|said| said.replace(PLACE, place(asked, &output))) else {
            doing.begun.tried = Some((ran, output));
            return Err(Reason::Tried);
        };
        let told = (said.clone(), asked.clone(), Instant::now());
        *lock(&self.quick.weather.0) = Some(told);
        let went = Went::Noted(said);
        doing.keeps(ran, &went);
        Ok(went)
    }
}

/// The command that tells the weather `asked` for: today's, and where the person is, unless it says
/// otherwise.
fn pick(asked: &Weather) -> Pick {
    let mut args = Map::new();
    args.insert("lang".to_owned(), json!(asked.lang.code()));
    args.insert("day".to_owned(), json!(asked.day.unwrap_or("today")));
    if let Some(Place::In(town, _)) = asked.place {
        let at = json!({ "lat": town.lat, "lon": town.lon, "zone": town.zone });
        args.insert("at".to_owned(), at);
    }
    Pick {
        key: WEATHER.to_owned(),
        command: TELL.to_owned(),
        args,
        said: String::new(),
    }
}

/// What the place is called: as the line has it, else as its language calls the one that was found.
fn place<'a>(asked: &Weather, found: &'a Value) -> &'a str {
    if let Some(Place::In(_, name)) = asked.place {
        return name;
    }
    let found = found["place"].as_str().unwrap_or_default();
    town_in(found, asked.lang).unwrap_or(found)
}
