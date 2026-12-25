---
status: accepted
date: 2026-12-12
decision-makers: Team endue
---

# Eris opens the day and closes it

Amended by [ADR 1002](1002-a-plain-question-about-the-weather-is-answered-with-no-model.md): the sentence of the weather
also answers a plain question about it, for another day or town, and a number below zero is read as people say it.

## Context and Problem Statement

At the first show of a day Eris says the profile's greeting, a fixed text (ADR 0502). What the day
holds (the schedule, what agents finished overnight, important mail, what waits, the weather) is
told only if the person builds a routine for it, and the end of the day passes without a word
(#1274, JV-05 of epic #1289). How does she open the day and close it, briefly, at a moment that
does not cut in, with what she says assembled on this computer?

## Decision Drivers

* About 30 seconds of speech: one sentence per part, at most six.
* Tact as for her feed (ADR 0625): never while she listens or thinks, the person writes to her,
  the screen is locked or do-not-disturb holds a warning.
* Assembled on the computer, without the brain; data kept locally for now.
* Nothing goes to the network until the person sets a place for the weather.
* Each part can be turned off; approvals stay in words, so the card has no buttons.

## Considered Options

* A built-in behaviour of the runtime beside speak-up and the feed.
* A routine in `routines.*` (ADR 0500) that the desk installs, whose line asks the brain for it.
* A greeting text with placeholders filled in by the profile.

## Decision Outcome

Chosen option: a built-in behaviour of the runtime (`packages/runtime/src/briefing/`), because a
routine runs the brain (cost, latency, the network) for what the computer already knows, and
placeholders cannot leave out what is empty or join counts into a sentence.

* **When.** The morning briefing is due from `desk.eris.briefing.morning-at` (07:00) until the
  evening one's time (18:00 while the evening one is off); the wrap-up from
  `desk.eris.briefing.evening-at` (18:00) until midnight. Each once a day, at the first moment the
  desk shows and the moment allows it (`feed/moment.ts`, as a high item), looked at every 30
  seconds and when the moment changes. Both are on by default (`desk.eris.briefing.morning`,
  `.evening`).
* **The greeting.** When the morning briefing is due it opens with the profile's greeting, which
  speak-up then does not say on its own (`briefingDue`); before the morning time the greeting
  stays as it was.
* **Parts**, each a switch `desk.eris.briefing.<part>`: `weather`; `schedule` (today's events; in
  the evening, what was held and tomorrow's first); `overnight` (runs of the index and routine
  runs that ended since the last wrap-up within a day, else 18 hours back; in the evening, today);
  `mail` (important unread by the feed's rule); `waiting` (the desk's waiting list); `tonight`
  (evening: routines due before the next morning and runs still going). A part with nothing keeps
  quiet in speech; a day with nothing is one line. The evening joins what waits and the mail into
  one "still left" sentence.
* **Reads.** Events and messages through the feed's one ask per kind (`feed/reads.ts`, shared so
  the person is asked once); a no turns the part's switch off, and the feed's source that
  reads the same, so no later briefing asks, and turning it on asks again (the weather's network too); runs through the index, which the runtime reads already; routines
  through `routines.list` and `routines.runs`. A read that fails is empty.
* **The card** is one of the page's overlays (`popover`) at the top centre of the desk: a title
  with the date and a row per part with its sentence and up to three entries. It takes no
  pointer, has no buttons, and goes with Escape, the next press anywhere, or after three minutes.
* **Weather.** `desk.eris.briefing.weather-source` has one choice, `met-norway`: MET Norway's
  Locationforecast 2.0 compact (free, credit "MET Norway", CC BY 4.0) through the core's
  `net.fetch`, with an identifying User-Agent and the place at two decimals, kept in the shell
  storage until its `Expires`. The morning gives now, the high and low and the worst sky of the
  rest of the day; the evening gives tomorrow's. Without the network it says so. Another source is
  another adapter in `weather.ts`.
* **Place.** `desk.eris.briefing.place` (`{ name, lat, lon }`, empty by default), found by name in
  Settings › Eris voice › Briefing through OpenStreetMap Nominatim on Enter only
  (`desk.briefing.find-place`), stored at two decimals. The runtime asks for `net:fetch` of
  `api.met.no` and `nominatim.openstreetmap.org` once, when the place is first looked for.
* **At the start** nothing is given or asked before the desk's start is over, when the person's
  settings are read, and before no overlay has covered the desk for six seconds: never over the
  first run (`feed/clear.ts`, the feed's rule and the Today card's).
* **When asked.** `desk.briefing.show` (agent, read-only) assembles it now, shows the card and
  answers the sentences for Eris to say ("브리핑해줘").
* **Kept** in the shell storage under `eris-briefing`: the day each kind was given, when the last
  wrap-up was, and the last forecast with its expiry.

### Consequences

* Good, because the day starts and ends with what matters, in her voice, without the brain or a
  routine to build, and with the person's switches over each part.
* Good, because nothing leaves the computer unless a place is set, and then only the place's name
  (once, to find it) and its coordinates at two decimals.
* Bad, because the weather has one source; the person's choice between sources may add another
  adapter (Open-Meteo, the Korea Meteorological Administration) later.
* Bad, because a routine run that is also a run of the index may be counted twice until the two
  carry a shared id.
* Bad, because until the attention state of JV-11 (#1281) feeds `momentFor`, a meeting or a shared
  screen does not hold the briefing; a locked screen and do-not-disturb do.

## More Information

* ADR 0502 (speak-up and the greeting), ADR 0625 (the feed, its moment and reads), ADR 0500
  (routines).
* MET Norway's terms of service ask for an identifying User-Agent, coordinates of at most four
  decimals and caching by `Expires`; Nominatim's usage policy allows searches the person makes,
  one at a time, with an identifying User-Agent.
* Overturn: the times, parts and source are settings; a briefing in the brain's words would be a
  routine the person writes, which this does not prevent.
