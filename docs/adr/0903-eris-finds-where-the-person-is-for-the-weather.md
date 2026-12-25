---
status: accepted
date: 2026-12-23
decision-makers: Team endue
---

# Eris finds where the person is, for the weather

Builds on [ADR 0626](0626-eris-opens-the-day-and-closes-it.md) (her morning card and its
place) and [ADR 0464](0464-eris-asks-only-before-what-matters.md) (what she asks before).

Amended by [ADR 1002](1002-a-plain-question-about-the-weather-is-answered-with-no-model.md): `desk.weather` answers for
the next seven days and for a town by its name too, and a plain question about the weather is answered with no model.

## Context and Problem Statement

Asked "today's weather", Eris said no place was set, then read a weather site for a city she
assumed. Her morning card only knows a place the person typed in Settings › Eris voice › Briefing,
and she had no tool that says where the person is or what the weather is there. Most people never
set a place, so the weather in her day and in her answers was missing or guessed.

## Decision Drivers

* An answer about the weather where the person is, without asking them to type a city first
* A place the person set always wins, and they can turn the finding off
* No key, no account and nothing kept of the person's address on the network
* The same forecast her morning card already reads (MET Norway)

## Considered Options

* Find the place from the network address (GeoJS over HTTPS), then from the time zone
* The operating system's location services
* Keep asking the person to set a place

## Decision Outcome

Chosen option: "find the place from the network address, then from the time zone", because it
works on every desk with no permission prompt of the OS, and an approximate city is enough for a
forecast.

* **Two read-only tools.** `desk.place.here` says where the person is: the place they set
  (`source: "set"`), else one found from the network (`"network"`, approximate, with its country and
  time zone), else the city of the desk's time zone (`"time-zone"`, through the geocoder the card
  already uses). `desk.weather {day}` gives today's or tomorrow's forecast there, naming the source,
  or says no place could be found or the forecast could not be read.
* **The lookup.** `https://get.geojs.io/v1/ip/geo.json`, free and keyless. Only the city, region,
  country, time zone and the coordinates rounded to two decimals are kept, in memory, for an hour;
  the network address is never kept. A lookup that finds nothing is not kept, so the next asks again.
* **The person decides.** `desk.eris.briefing.place-auto` (on by default) turns the finding off; a
  place they set is used as it is. The briefing's network permission names GeoJS beside the forecast
  and the geocoder. Her morning card uses the found place too when none is set.

### Consequences

* Good, because "today's weather" is answered where the person is, and her card says the weather on
  a desk where no one set a place.
* Good, because nothing new is asked of the OS, and the setting turns it off.
* Bad, because a network address can be far from the person (a VPN, a mobile network): the answer
  says the place is approximate, and a place they set fixes it.
* Bad, because GeoJS states no formal terms of service; it describes itself as a free, unlimited
  production instance. Should it stop answering, the time zone still names a city.

## More Information

Code: `packages/runtime/src/briefing/here.ts`, `here-commands.ts`, `mount.ts`, `settings.ts`;
`packages/runtime/src/settings-ui/eris-briefing.ts`. Tests: `briefing/here.test.ts`.
GeoJS: github.com/jloh/geojs. `docs/ko/desk-structure.md` needs no change.
