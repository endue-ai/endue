---
status: accepted
date: 2026-12-25
decision-makers: Team endue
---

# The decision model opens the app or site a line names

Builds on [ADR 0472](0472-a-short-line-runs-without-the-brain-through-one-catalogue.md) (one catalogue, one
question), [ADR 0984](0984-an-app-is-opened-by-its-name-with-no-model.md) (an app by its name) and
[ADR 0987](0987-a-site-is-opened-by-its-name-and-searched-with-no-model.md) (a site by its name).

## Context and Problem Statement

A line that asks for an app or a site in words of the lists opens it with no model. "포토샵이나 좀 켜 볼까", "심심한데
유튜브나 좀 볼까" and "put YouTube up for me" fit no list and take two answers of the brain. The decision model could
tell in some 0.2 to 0.6 s that opening it is all that is asked, but its questions had no room for that: no choice
spoke of a site, and the one that opens an app takes one of the apps that run.

The question about apps had a hole besides. Asked about "엣지 창 좀 치워 줄래" with Edge closed, the model could only
say that the line names none of the apps, which was read as the app in front, whose window would have been closed.

Some 200 apps are installed, 157 sites are known and a question holds 64 choices. Who says what is meant, and what
is the model told?

## Decision Drivers

* The model says what a line asks for; an address or an app's id never comes from it
* A choice that no line can take, and two for one thing, cost the right one certainty
* What is asked of an app that is not there is not done to another
* What is installed is not sent
* "네이버 부동산 좀 보자" names a site and asks for another page of it

## Considered Options

* What the line names is read off it, and the choices tell of that
* One choice for any website, and which one read off the line afterwards
* A question of its own: which of the sites, or of the apps, most asked for
* More words in the lists

## Decision Outcome

Chosen option: "what the line names is read off it, and the choices tell of that". For "네이버 부동산 좀 보자" the
model reads "Open Naver (naver.com) or bring it forward, its app or the first page of its website, and nothing more
than that", and can tell that this is not what was asked. "Any website" hides that. A question of its own holds a
third of either and says what is installed. The lists grow anyway, and will never have every way to say it.

* **What is named** (`desk_intent::There`, from desk-spoken's `apps_named` and `site_named`): a name that stands by
  itself somewhere in the line, the longest where one is part of another, so "네이버 지도" and "네이버 웨일" are not
  Naver. In Korean a particle may follow it, and in other languages the letters beside it are of another script or
  none, so "알리바이", "youtubers" and "システム" name none. A line that names two sites has none.
* **A site**: the catalogue's row `web.open` needs `site`, and its sentence holds `$site`, the name and the host. It
  is a choice only for a line that names one, and then `computer.open` is none, for `web.open` opens an app of the
  site's name before its page, as in ADR 0987. Where the page opens is read off the line too: in the browser it
  names, running or not. A line that names two, or an app that has nothing to do with it ("슬랙 보면서 유튜브나 좀
  볼까"), is the brain's.
* **An app that does not run**, or one of the desk's own, is told of, before those that run, where the line names it.
  `computer.open` alone takes it; another row with it is the brain's. One named after a thing ("사진", "음악") is not
  told of, as ADR 0984 leaves it to the brain.
* **`other`** answers for an app that is not told of, and is the brain's. `none` now says that the line names no app:
  only then is an act done in the app in front.

### Consequences

* Good, because the model may be wrong only about whether, never about which.
* Good, because of what is installed the model hears only a name that the line itself holds.
* Bad, because the installed apps are listed for every line the model is asked about: 12 ms for 214 on a Mac.
* Bad, because "네이버 부동산" is told from Naver by the model alone. The examples that must go to the brain hold such
  lines, so the score says how well.
* Neutral, because the scored set grew from 180 lines to 205, so it is scored as it is now. Until then the model
  answers in no language, and nobody has met the hole.

### Confirmation

`crates/desk-spoken/src/inside.rs` (where a name stands by itself), `src/sites/named.rs` (the one site of a line and
the apps beside it), `crates/desk-intent/tests/there.rs` (what is told of), `tests/questions.rs` (which choices a line
has), `tests/read.rs` (an app that does not run is only opened), `tests/catalogue.rs` (the examples have what they
expect among their choices), `crates/desk-core/tests/site_picked.rs` and `app_picked.rs` (what opens where, and what
is the brain's).
