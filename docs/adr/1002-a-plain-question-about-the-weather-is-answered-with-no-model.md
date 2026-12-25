---
status: accepted
date: 2026-12-25
decision-makers: Team endue
---

# A plain question about the weather is answered with no model

Builds on [ADR 0985](0985-a-small-act-asked-for-in-everyday-words-runs-with-no-model.md) (a small act in everyday words)
and [ADR 0992](0992-a-line-that-asks-for-several-plain-things-is-done-with-no-model.md) (several things in one line).
Amends [ADR 0903](0903-eris-finds-where-the-person-is-for-the-weather.md), where `desk.weather` answered for today or
tomorrow and where the person is, and [ADR 0626](0626-eris-opens-the-day-and-closes-it.md), whose morning card has read
the forecast so far.

## Context and Problem Statement

"오늘 날씨 알려 줘" is asked of an assistant day after day. Asked of Eris it was two answers of her brain or more, of some 4.4
seconds each: one that calls `desk.weather`, and one that makes a sentence of what came. The desk had all of it before she
was asked: the place, the forecast, which it keeps until it expires, and the sentence, which her morning card says each
day. How is the question answered at once, for each day that the forecast reaches and each town that people ask about, and
never where a line asks for something else ("우산 가져갈까?")?

## Decision Drivers

* As fast as the forecast itself, with nothing asked of a model
* What the person says goes nowhere, not even the name of the town
* A line that asks for more than the weather is her brain's, and so is one that no forecast comes for
* Her brain answers for the weekend or for another town with one call as well

## Considered Options

* The desk reads the line from end to end, by its words and by a table of towns, and its command says the sentence
* One act more in the everyday tables (ADR 0985), for today's weather here
* The decision model picks the day and the town
* A small model puts the sentence together

## Decision Outcome

Chosen option: "the desk reads the line from end to end". A row of the everyday tables is a whole line with one name in it
at most. Here the day, the town and the words around them stand in any order, so a table of whole lines would be thousands
of rows and still not know Busan. The decision model picks one of the rows that it was scored on (ADR 0472): days and towns
would mean a new scoring, and a call where none is needed. A small model is still a wait for a model.

* **Reading** (`crates/desk-spoken/src/weather.rs`). `weather/<language>.txt` holds how people ask: the words for the
  weather, for each day, for "here", and those that ask and say no more ("알려 줘", "please"). A line is a question about
  the weather only if it is made of these and of one town from end to end. A word that is in no table makes the line her
  brain's: "비 와?", "어제", "다음 주", "우산". So does a second day, or a second town, unless one is a part of the other
  ("서울 강남").
* **The towns** (`towns.rs`, `towns/*.txt`): 484 of them, those of Korea and the ones people ask about elsewhere, each with
  where it is, its time zone and its names in the desk's six languages. The coordinates and the zones are from GeoNames
  (CC BY 4.0, `crates/desk-spoken/NOTICE`). The forecast is asked for by coordinates at two decimals as before, so the
  name of the town reaches nobody. A town that is not in the table is her brain's, whose command looks it up.
* **Two commands** (`packages/runtime/src/briefing/weather-commands.ts`). `desk.weather`, for her brain and other agents,
  now takes `after-tomorrow`, a weekday, `weekend` and `week` besides today and tomorrow, and `place`, a town by its name.
  `desk.weather.tell` is for the desk itself and is not offered to agents. It takes the day, the language of the line and
  the coordinates of the town, and answers the sentence. The name of the place is left open in it (`{place}`): the core
  has the towns' names in each language, so "Seoul", which is what the network calls it, is "서울" to who asks in Korean.
* **The sentence** (`weather-said.ts`) is the one of the morning card, with the day in front. For a week or a weekend it
  gives the range of the highs and the lows and names the days with rain, snow or a storm. With less than three hours left of today,
  it says how it is now and goes on to tomorrow. Below zero a number is read as people say it: "영하 7도", "マイナス7度".
* **Going on from it.** "내일은?" and "부산은?" name no weather. They ask for it only while the last thing that she said is the
  weather, and for ten minutes at most; what they leave out is as it was asked before. When no place can be found she asks
  which town is meant, and "부산" alone answers that.
* **In a line of several things** the weather is asked for last or the line is her brain's: what she says would be lost behind
  what comes after it. Where the screen did not show that something before it was done, she says that too.
* **Where no forecast comes** (no network, no permission, a source that fails) the line is her brain's, which is told what was
  tried. An app called Weather opens where the line opens it ("날씨 열어 줘").

Two things that stood in the way were mended with it. After about 23:00 "today" held no hour of the forecast any more, and the
answer was that there is no network; the hour that is under way now counts. And a request with a tilde at its end, as people type
it in Korean ("알려 줘~"), was read by none of the desk's tables; the tilde is a mark like the full stop now, for every request.

### Consequences

* Good, because the weather is told as soon as the forecast is there. Reading a line takes 5 µs, and less than 50 ms the
  first time after a start, when the tables are read (an optimized build, on a busy machine). While a forecast is kept nothing
  goes over the network. The forecasts for the last twelve other places are kept until they expire too, so "그럼 내일은?"
  fetches nothing.
* Good, because "내일 뉴욕 날씨" is about the day that is tomorrow in New York.
* Bad, because the words are written down by hand. What is asked in a way that nobody thought of goes to her brain, as before.
* Bad, because the forecast for the days ahead comes six hours at a time: rain late on a Sunday may be told of the Monday.
* Neutral, because a yes or no ("내일 비 와?"), a date ("25일 날씨"), next week, and two towns in one line stay her brain's.
  So does a country ahead of a town ("일본 도쿄").

### Confirmation

`crates/desk-spoken/src/weather/tests.rs` (how it is asked for in six languages, what asks for more, a day or a town alone,
marks, case and accents, a long line, every word of the tables) and `src/towns.rs` (each line of the tables, one
town to a name, what each language calls it); `crates/desk-core/tests/weather_line.rs` (from the line to the command and
back: `told`, `next`, `handed`); `packages/runtime/src/briefing/weather-commands.test.ts`, `weather-said.test.ts`,
`weather-days.test.ts`, `forecasts.test.ts` (each day of the week from each other, midnight, the last hours of a day, clocks
that change, a town in another zone, no network, no place, what is kept). Not measured: how often people ask in a way that is
read, beyond the lines these tables were written from.
