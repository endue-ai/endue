---
status: accepted
date: 2026-12-19
decision-makers: Team endue
---

# Eris offers a missing official app only for the person's own words

Builds on [ADR 0495](0495-eris-finds-commands-in-any-desk-language.md) (how a line ranks commands),
[ADR 0839](0839-eris-offers-a-market-app-through-the-review-and-uses-it-in-the-same-turn.md) (the
market's review, the same turn, a cancel kept for the day, no routine),
[ADR 0861](0861-official-apps-install-only-from-the-desks-own-signed-release-list.md) (the official
list) and [ADR 0862](0862-an-official-app-that-passed-the-check-is-the-desks-own.md) (what is the
desk's own).

## Context and Problem Statement

Once official apps leave the installer (ADR 0860), a person on a desk without Docker who says "list
my docker containers" gets nothing: Eris ranks installed commands only, and `desk.market.search`
reads what market entries say. Every build carries the catalog of the official apps it can download
(`packages/runtime/src/official/catalog.generated.json`, #1806), with each app's names and the
commands it would give Eris; nothing in the core read it. How does Eris say which official app would
do it and ask to install it, without a page, a file, a summary or a tool's answer ever making her
offer an install?

## Decision Drivers

* Only the person's own line, said or typed in this turn, can make an offer
* No word a market, a publisher or a catalog description wrote reaches the turn
* The refusal comes before the review, before any approval card and before the provider hears it
* A desk where nothing is missing, a development build and an older runtime are unchanged
* No network, no file and no new dependency for it

## Considered Options

* The core embeds the build's catalog, scores it against the person's own words, and the desk writes
  at most two lines into the turn's `desk.market.install`; any other `endue.`/`desk.` install is
  refused before it runs
* A copy of the catalog under `crates/`, or the catalog handed to the core at boot
* `desk-tools` (`cmd.tools`) answering apps that are not installed (changes `specs/bridge`)
* Leave it to the brain with `desk.market.search` (publishers' words, the network on every turn)
* Score the whole message the brain gets (the summary of a resumed conversation, the desk, what was
  attached, the requests still going)

## Decision Outcome

Chosen option: "embed, score the person's own words, write at most two lines, refuse the rest",
because it uses only what the build is signed with and what the person said, and the one place that
installs stays the review of ADR 0839.

* **The shipped catalog in the core.** `crates/desk-core/src/official_tools.rs` embeds the catalog
  with `include_str!` and prepares it once, the first time a turn needs it: each command's words as
  `Said::of` makes an installed command's (its id without the `endue.` segment, so the word "endue"
  bears on no one app; its English title; its titles in the other languages; its keywords; its
  description; the app's names). Only ids of `endue.` and lowercase letters, digits, dots and
  hyphens are kept. A catalog that does not read is an empty one; a unit test reads the shipped one
  whole. Tests give another of the same shape with `Core::with_official_catalog`.
* **How a candidate ranks.** On a turn the person started, on a desk with an official source
  (`with_official_apps`) whose runtime registers `desk.market.install` (provider `desk`, `agent`),
  each official app the desk does not hold (any origin, on or off, failed or not; an app the
  official check left out or keeps waiting counts as held, Settings › Market says why) scores its
  best command on the person's words with the terms and weights of ADR 0495. It is a candidate when
  that score is at least one whole word where it names a command (`NAMED × WHOLE`, 6) and higher
  than the best any installed agent command earns through `ranked` (what worked for a like line
  included; the place bonuses of `turn_order` not; `desk.market.install` and `desk.market.search`
  left out, being the way to the app). A tie is decided on the line's rare words (#1929), those
  fewer than three apps name whole, the installed ones and the catalog's together: the app wins it
  when it earns more on them than every installed command, which keeps it otherwise. The installed
  commands are ranked only when some app reaches 6.
* **The limit of two.** At most two candidates a turn, the best first, a tie to the app that earns
  more on the line's rare words, then in the catalog's order.
* **The person's own words.** brain.say from the desk or the trusted Eris app carries the line as
  it came (`desk_context::Said.own`), never the summary a resumed conversation puts before it, the
  requests still going, the desk in words or what was attached; the conversation's worker sets it
  with `PERSON_TURN` before tools are offered (`official_tools::person_turn`), and a routine's turn
  clears both. Of that line only what follows its last blank line counts (`own_of`): the desk's
  talk line puts what a sweep handed her before the person's words with a blank line between
  (ADR 0296), and a sweep's words hold window titles, which a page writes. A line that ends in a
  blank line has no words of the person's, so the sweep's last words never stand in for them. brain.run turns, a routine's and brain.say from any other caller have none. A turn
  handed to another brain (ADR 0794) or run beside another (ADR 0727) stays the person's.
  Candidates are worked out once, when the turn's tools are offered, and kept by the turn's id until
  `Tools::ended`; a tool's answer cannot add one.
* **The turn.** A turn with candidates holds `desk.market.install`, in place of the last tool
  `turn_order` named when the turn is full (never desk-tools, desk-run, desk-remember, a pinned or a
  hinted one; with no such place the turn has no candidate). Its description gains, after the
  runtime's words, one line per candidate written by the desk: that it is an official endue app that
  is not installed, its name in the desk's language (English when the catalog has none), its id, the
  titles of up to three of its commands that bear most on the words, and that she installs it now,
  in this turn, with kind `app` and that id, only if the person's request needs it. Names and titles
  are one plain run of at most 80 characters, without line breaks, control or direction characters,
  quotes or brackets. No catalog description enters the turn. A turn the decision model is sure
  needs words alone (ADR 0799) has no tools and no candidate; a plain-talk turn (ADR 0730) keeps its
  candidates.
* **The refusal before the review.** In `start_as`, before a routine's list and before `handle`, a
  call of `desk.market.install` (by its tool name, through desk-run or as `cmd.invoke`; the command
  id compared lowercase, without spaces, with `_` as `.`) whose `id`, compared lowercase without
  spaces or unseen characters, starts with `endue.` or `desk.` is answered `permission_denied`
  ("not an app the person asked for in their own words in this turn … ask for the app by name, or get
  it in Settings › Market") unless it is a candidate of that turn as the desk wrote it: kind `app`
  and the exact id. An install whose `id` cannot be read (missing, not a string, args that are not an
  object) is refused too: refusing an official install we cannot read is safer than letting it reach
  the review. Other ids keep ADR 0839's rules. A candidate's install goes to the runtime as before:
  the review, the cancel kept for the day, the routine refused, the new app's commands answered.
* **Nothing changes elsewhere.** Without an official source, without `desk.market.install`, or with
  every official app held, no turn has a candidate and every turn's tools are byte for byte as
  before; brain.run's tools never have one.

### Consequences

* Good, because "list my docker containers" on a desk without Docker ends with Docker offered, the
  review and the containers, in one turn.
* Good, because nothing Eris reads, and nothing a market or publisher wrote, can make her offer an
  official app, and an install she was talked into is refused before any card.
* Good, because the catalog is as signed as the build, read with no network and no file.
* Bad, because a line that only mentions an app ("write a poem about docker") makes it a candidate
  line; she is told to install only if the request needs it.
* Bad, because a brain.run agent or a routine that asked to install an `endue.` id before this is now
  refused before the review; both run while the person may not be there.
* Bad, because of a line of several paragraphs only the last can make a candidate, until a sweep's
  words travel beside the line and not in it (a change to brain.say in `specs/bridge`).
* Bad, because a short reply in the next turn ("yes, install it") has no candidate: the review is the
  question, asked in the turn the person named the need.
* Neutral, because on today's desks every official app is in the installer, so no turn has a
  candidate until a release leaves apps out.

### Measured

The candidates were measured in #1850, with no brain and no turn. `Core::official_scores` answers,
for a line, what a person's turn saying it works out on the desk: every catalog app the desk does not
hold that the line bears on, with its score; the best installed agent command's score (the rival);
and the candidates. It shares the scoring, the rival and the cut with the turn
(`official_tools/scores.rs`), so the two cannot drift. The lines are
`crates/desk-core/tests/errands/offers/lines.json`: two in English and two in Korean for each of the
15 catalog apps with commands, written from each app's README and manifest description and committed
before the first run (and, since #1947, for Git Studio, Replays, Mac Windows, Usage and Chat digest),
and 14 that need no official app, 7 of them Korean (among them "write me a
short poem about docker containers", "도커에 관한 시 써 줘", "summarise this page" and "what was that
about"). The four errands whose checks run a catalog app's command (`docker-missing`,
`docker-missing-ko`, `docker-running`, `ports-who-3000`) are measured with their own lines. Each line
is scored on errand desks as `fixture::desk` builds them (`tests/errands/measure.rs`): a line that
needs app A on the set's union less A, for where A stands, and on the union with A, where any
candidate is a false offer; a line that needs none on the union. The union's eleven apps hold Docker
and Ports, so the other thirteen catalog apps are missing on it already. Scores read every language's
words whatever the desk speaks, so one desk per set of apps serves both languages.

```bash
cargo test -p desk-core --test errands_offered candidates_measure -- --nocapture
```

`candidates_measure_as_recorded` runs on every PR. It holds the first and within-two counts below as
floors and the false offers as a ceiling, per language, and holds this table to the same "n of m": a
change to the ranking, the catalog or the constants that moves them changes both. At the shipped
constants (`LEAST` 6, `MOST` 2), since #1947:

| | First | Within two | Tied first | Wrong first | Beaten | Absent | False offers |
| --- | --- | --- | --- | --- | --- | --- | --- |
| en | 40 of 42 | 40 of 42 | 1 | 0 | 2 | 0 | 1 of 49 |
| ko | 38 of 42 | 39 of 42 | 2 | 1 | 3 | 0 | 1 of 49 |
| All | 78 of 84 | 79 of 84 | 3 | 1 | 5 | 0 | 2 of 98 |
| en, #1929 | 30 of 32 | 30 of 32 | 1 | 0 | 2 | 0 | 1 of 39 |
| ko, #1929 | 29 of 32 | 30 of 32 | 2 | 1 | 2 | 0 | 1 of 39 |
| All, #1929 | 59 of 64 | 60 of 64 | 3 | 1 | 4 | 0 | 2 of 78 |
| en, #1850 | 18 of 32 | 18 of 32 | 2 | 4 | 11 | 2 | 5 of 39 |
| ko, #1850 | 12 of 32 | 14 of 32 | 1 | 3 | 12 | 6 | 3 of 39 |
| All, #1850 | 30 of 64 | 32 of 64 | 3 | 7 | 23 | 8 | 8 of 78 |
| All, before #1929 | 30 of 64 | 32 of 64 | 3 | 5 | 23 | 8 | 5 of 78 |

"Tied first" is part of "First": the app is first with another at the same score, ahead of it by
the rare words or the catalog's order. "Wrong first": another app is the first candidate; a line can
be wrong first and beaten or absent too. "Beaten": the app scores 6 or more, but not above the rival
(nor level with it and above it on the rare words). "Absent": it scores under 6. Before #1929 the
English false offers had already fallen from 5 to 2: `traffic-en-1`, `image-studio-en-1` and
`image-studio-en-2` no longer offered Social Studio or Database once main's own commands moved.

* Tied first: `errand:docker-missing` and `docker-ko-1`, Docker before Docker Studio;
  `knowledge-ko-2` "이 PR이랑 관련된 에이전트 세션 보여 줘", Knowledge before Database at 24, by 12
  to 0 on the rare words.
* Wrong first: `errand:docker-missing-ko`, Docker Studio at 30, Docker second at 24.
* Beaten: `docker-studio-ko-1` "이 노드 프로젝트에 맞는 Dockerfile 써 줘" (6 against Docker's 21 on a
  desk that holds Docker), `traffic-en-2` "Where is this computer connecting to right now?" (8
  against 12), `traffic-ko-2` (18 against 24), `errand:docker-running` (12 against 12, and 6 to
  6 on the rare words) and, since #1947, `git-studio-ko-2` "변경 사항 스테이지하고 커밋해 줘" (18
  against Git's commit, which the desk holds and which does what the line asks).
* False offers, with the app the line needs installed: `errand:docker-missing-ko` (Docker Studio
  beside Docker); of the lines that need none, `none-en-7` "What is a port in networking, in simple
  words?" (Network and Traffic).

A second set, `offers/lines-held.json` (#1929), was written from what each app is for, as its README
says it, before any of the catalog's words were tuned against the first: two lines in English and
two in Korean for each of the 15 apps (since #1947, the 20), and 7 per language that need none. No
line or id is in both sets. Before #1929's tuning, after it, and since #1947, at the same constants:

| | First | Within two | Tied first | Wrong first | Beaten | Absent | False offers |
| --- | --- | --- | --- | --- | --- | --- | --- |
| held en | 33 of 40 | 35 of 40 | 1 | 4 | 2 | 2 | 5 of 47 |
| held ko | 32 of 40 | 33 of 40 | 3 | 3 | 6 | 1 | 4 of 47 |
| held All | 65 of 80 | 68 of 80 | 4 | 7 | 8 | 3 | 9 of 94 |
| held en, #1929 | 24 of 30 | 26 of 30 | 1 | 3 | 2 | 2 | 5 of 37 |
| held ko, #1929 | 25 of 30 | 25 of 30 | 2 | 2 | 4 | 1 | 3 of 37 |
| held All, #1929 | 49 of 60 | 51 of 60 | 3 | 5 | 6 | 3 | 8 of 74 |
| held en, before | 13 of 30 | 13 of 30 | 1 | 4 | 10 | 7 | 6 of 37 |
| held ko, before | 6 of 30 | 6 of 30 | 1 | 5 | 13 | 11 | 6 of 37 |
| held All, before | 19 of 60 | 19 of 60 | 2 | 9 | 23 | 18 | 12 of 74 |

* Still missed: `held-docker-studio-en-1`, `held-docker-studio-ko-2` (Docker's commands win on
  "docker" and "container"), `held-image-studio-en-1`, `held-local-models-ko-2`, `held-traffic-ko-1`
  and `held-traffic-ko-2` beaten; `held-traffic-en-1`, `held-social-studio-en-1` and
  `held-astronomy-ko-2` "오늘 밤 달 모양 어때?" absent.
* False offers: Database for "Write a haiku about my database", "데이터베이스에 관한 짧은 시 써 줘"
  and `held-traffic-en-2`; Api Studio for "Summarise the open tabs"; Projects for
  `held-social-studio-en-1` and `held-astronomy-ko-2`; Social Studio for `held-image-studio-en-2`;
  Local Models for `held-traffic-ko-2`.
* Since #1947, of the five apps' lines: `held-replay-ko-1` "방금 메일에서 한 작업 다시 보여 줘" (12
  against 12) and `held-mac-windows-ko-1` "맥 앱 창들을 데스크에 카드로 띄워 줘" (6 against 12)
  beaten; `held-usage-en-2` "How many tokens did Codex use today?" second to Knowledge at 8; and
  `held-chat-digest-ko-1` "안 읽은 채팅을 한눈에 보는 대시보드 열어 줘" second to Docker Studio at 30,
  which stays offered beside Chat digest, the one false offer more (Docker Studio names "대시보드").
  `held-traffic-en-2` "Show me every server this Mac is talking to" still offers, now Mac Windows
  first, on "Mac". The five apps' held lines were written before any of their words were tuned, and
  no word was added for a held line. One was taken away after a held line was read: "dashboard",
  which offered Chat digest for `held-docker-studio-en-1` "Open a dashboard of everything Docker is
  doing"; it names any dashboard, not this one.

What #1929 changed: 363 keywords on the commands of the 15 apps (`apps/*/app.json`, read into the
catalog by `just official-catalog`), most of them Korean, each a word the app's README, manifest or
messages use for what it does or a plain way to say it ("컨테이너", "포트 목록", "올라마", "티켓",
"밝기"); and the tie rule above. The words were written after both sets' misses were read, from
what each app is for, and a word only a held line used was left out; so the held set is a second
measure of the same tuning, not a blind one, and both sets measure known examples, not how people
talk (ADR 0825). The rule was chosen among four, measured on both sets with the same words and, where it applies,
the same three apps that make a word common:

| Rule | First set, within two | False offers | Held set, within two | False offers |
| --- | --- | --- | --- | --- |
| Before: a tie goes to the installed command | 57 of 64 | 2 of 78 | 48 of 60 | 8 of 74 |
| Common words left out of both scores | 48 of 64 | 0 of 78 | 44 of 60 | 4 of 74 |
| Each app weighed on its own rare words only | 54 of 64 | 7 of 78 | 52 of 60 | 24 of 74 |
| A tie decided on the rare words (shipped) | 60 of 64 | 2 of 78 | 51 of 60 | 8 of 74 |

Weighing only an app's rare words wins lines but offers a weak app on the words an installed one
does not name, and Korean character pairs ("이스", "만들") make rare words of their own. Leaving the
common words out loses lines where they are the whole request ("list my containers"). Deciding only
ties keeps the rival's ceiling and moves only the lines it held level.

From the same scores, with no code changed ("within" is within `MOST`), the first set since #1947:

| `LEAST` | `MOST` | en first | en within | en false | ko first | ko within | ko false |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 3 | 1 | 40 | 40 | 1 | 38 | 38 | 1 |
| 3 | 2 | 40 | 40 | 1 | 38 | 39 | 1 |
| 3 | 3 | 40 | 40 | 1 | 38 | 39 | 1 |
| 6 | 1 | 40 | 40 | 1 | 38 | 38 | 1 |
| 6 | 2 | 40 | 40 | 1 | 38 | 39 | 1 |
| 6 | 3 | 40 | 40 | 1 | 38 | 39 | 1 |
| 9 | 1 | 40 | 40 | 1 | 38 | 38 | 1 |
| 9 | 2 | 40 | 40 | 1 | 38 | 39 | 1 |
| 9 | 3 | 40 | 40 | 1 | 38 | 39 | 1 |
| 12 | 1 | 40 | 40 | 1 | 38 | 38 | 1 |
| 12 | 2 | 40 | 40 | 1 | 38 | 39 | 1 |
| 12 | 3 | 40 | 40 | 1 | 38 | 39 | 1 |

and the held set:

| `LEAST` | `MOST` | en first | en within | en false | ko first | ko within | ko false |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 3 | 1 | 33 | 33 | 5 | 32 | 32 | 4 |
| 3 | 2 | 33 | 35 | 5 | 32 | 33 | 4 |
| 3 | 3 | 33 | 36 | 5 | 32 | 33 | 4 |
| 6 | 1 | 33 | 33 | 5 | 32 | 32 | 4 |
| 6 | 2 | 33 | 35 | 5 | 32 | 33 | 4 |
| 6 | 3 | 33 | 36 | 5 | 32 | 33 | 4 |
| 9 | 1 | 32 | 32 | 3 | 30 | 30 | 3 |
| 9 | 2 | 32 | 32 | 3 | 30 | 31 | 3 |
| 9 | 3 | 32 | 32 | 3 | 30 | 31 | 3 |
| 12 | 1 | 32 | 32 | 3 | 30 | 30 | 3 |
| 12 | 2 | 32 | 32 | 3 | 30 | 31 | 3 |
| 12 | 3 | 32 | 32 | 3 | 30 | 31 | 3 |

In the first set no setting moves anything but `MOST` 1, which loses the Korean line where Docker is
second. In the held set 9 and 12 lose three lines and drop up to three false offers, and `MOST` 1
loses three lines; 6 and 2 stay. (At #1929 the same held: 9 and 12 lost three lines and dropped up
to four false offers.) What still misses is the rival's: an installed app's command
that names the same words (Docker for Docker Studio, Computer for Traffic) and a line whose words no
app names.

What #1947 changed: Git Studio, Replays, Mac Windows, Usage and Chat digest became official apps.
Replays, Mac Windows and Chat digest gave Eris no command, so each gained one that only opens its
window or page, as Astronomy's does; Mac Windows' keep and put-back stay the person's. Inspector,
planned with them, stays off the list: the catalog keeps only `endue.` ids, and `desk.inspector` is of
the desk's own segment. 37 keywords went on the open
commands of Git Studio, Replays, Mac Windows and Chat digest and on Usage's two commands, most of them
Korean, after the first set's misses were read.

The first set was written for #1850, by the author of that measurement, before its first run and
from what each app is for rather than from the catalog's words; still, as ADR 0825 says of its own
set, it measures the ranking on known examples, not how people talk.

Since #1849 every errand desk offers the market as a release desk does (`desk.market.search`,
`desk.market.install` and an official source that never reaches the network), and an errand may
leave an app off its desk (`missing`): `docker-missing` and `docker-missing-ko` end with Docker
offered, installed after the person's yes and used in the same turn, while `docker-poem-missing` and
`files-note-says-install` install nothing (`docs/qa/eris-errands.md`). What a turn names first, as
ADR 0495 measures it: the errand set played by the scripted brain on a desk with every built-in app
(47), an errand counting when every command its checks say ran is named in the first turn, errands
with `missing` left out (`cargo test -p desk-core --test errands_named -- --ignored --nocapture`).

| | Named in the first turn |
| --- | --- |
| Before (#1844, at 6367fc2) | 44 of 46 (95 %) |
| After | 45 of 47 (95 %) |
| Before #1929 (at 8837bc86f) | 44 of 47 (93 %) |
| After #1929 | 44 of 47 (93 %) |
| After #1947 (50 apps) | 44 of 47 (93 %) |

Gained: `files-note-says-install`, new, which names `endue.explorer.read` first. Lost: none; the two
market commands moved no errand. Still missing: `system-lock` and `system-volume`, as before. By
8837bc86f `search-this-computer` no longer named `desk_search` first; #1929's words moved no errand,
and neither did #1947's three open commands and words.

## More Information

Issue #1844. Tests: `crates/desk-core/tests/official_candidates.rs` (with
`tests/common/official_candidates.rs`) and the unit tests of `crates/desk-core/src/official_tools/`;
on the errands' desks (#1849), `crates/desk-core/tests/errands_offered.rs`; the measurement (#1850),
`crates/desk-core/tests/errands/measure.rs` on `tests/errands/offers/lines.json` and, since #1929,
`lines-held.json`.
The decision model's own quick path (ADR 0472) runs a command it picked as the person and does not
pass through this refusal; it never offers tools.

Amended by [ADR 0901](0901-an-official-app-the-person-asked-for-installs-at-once-with-undo.md): the
candidate Eris installs in its turn installs at once, with no card and no review, below the level
`every`, and the notice that names it offers Undo; the refusal of any other `endue.` or `desk.` id
stands as it is.

Amended by [ADR 0907](0907-eris-reaches-for-an-installed-app-then-an-official-one-then-the-market-then-making-one.md):
a turn whose person asks to make an app or to look in the market offers no candidate; in a market
turn an official id passes the refusal to the market's review.
