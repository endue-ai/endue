---
status: accepted
date: 2026-12-19
decision-makers: Team endue
---

# Eris remembers the text on screen once the person turns it on

Builds on [ADR 0615](0615-the-persons-line-carries-the-app-in-front.md) (the app in front, read over
Accessibility with each line), [ADR 0630](0630-eris-reads-the-room-before-she-speaks.md) (a thread
that looks at the screen every couple of seconds),
[ADR 0822](0822-the-macs-windows-are-live-cards-and-a-press-brings-the-real-one.md) (raising another
app's window) and [ADR 0667](0667-one-registry-of-everything-eris-keeps.md) (one list of what Eris
keeps).

## Context and Problem Statement

"Where was that price I saw earlier?" has no answer today: what the app in front shows reaches Eris
only with the line the person says over it (ADR 0615), and nothing is kept. The person wants the desk
to keep what was on screen so Eris can say where and when, what differed between the places, and
bring that window or page back, without pictures, without anything leaving this computer, and with
the person's secrets never kept. How is it read, kept, found and forgotten, and at what cost?

## Decision Drivers

* Off until the person turns it on, with a plain statement of what is kept; nothing synced.
* Never kept: password managers, banking apps, private browser windows, secure fields, the desk
  itself, the apps the person lists; "stop remembering" and "forget the last ten minutes" by voice.
* Korean words found inside sentences, which FTS5's `unicode61` (desk-memory's index) does not do.
* Read only when the window in front or its text may have changed, at a bounded rate.
* An answer names the time, app, window and words, says what differs (prices), and "take me there".

## Considered Options

* Screenshots and OCR: out of scope, pictures hold more than words, and OCR costs more than AX.
* Accessibility notifications (`AXObserver`) for every value change of every app: exact, but a run
  loop per app and a flood of events from busy pages.
* The window in front read over Accessibility when it changes, polled with the attention thread's
  cheap reads (the app in front, the window list, the input's age), at a bounded rate.
* Nothing kept, the screen read again when asked: cannot answer "earlier".

## Decision Outcome

Chosen option: "the window in front read over Accessibility when it changes", because it needs no
new platform code (`Computer::front_app`, `windows`, `focused`, `tree`, `front`), costs nothing
while the window stays as it is, and keeps only words.

* **Switch.** The desk setting `desk.eris.seen` is off; Settings › Eris voice › What was on screen
  turns it on beside the statement of what is kept. `desk.eris.seen-skip` lists apps kept out
  (`desk.eris.context-skip` counts too). Both are mirrored to the core (`eris.seen`,
  `eris.seen-skip`) and closed to agents' `desk.settings.set`: only the person turns it on.
* **Reading.** A thread (`start_seen`, every 2 s) looks at the app in front; a window is read once
  it has been in front 1.5 s, at most once every 5 s, and the same window again only after the
  person's input and 20 s (120 s where the computer cannot tell input's age). A read walks at most
  30 levels and 1,000 elements of the focused window and keeps at most 16,000 characters: titles,
  descriptions and the values of text elements, never a secure field or what is below it, nor the
  menu bar; numbers that pass the card check are kept as dots. Nothing is read while a password
  field has the focus. Other systems answer `unsupported` and keep nothing.
* **Never read.** The desk (its process, `ai.endue.*`), password managers (ADR 0615's list), banking
  and finance apps ("bank" in the bundle id or name, in the six languages, and a short list),
  listed apps, and private browser windows: a title that says so, or a private-mode label in the
  browser's own toolbar, outside the page. A browser that shows neither is read; the person can
  list it.
* **Store.** desk-memory's `seen`: `<data>/seen/seen.sqlite`, outside the memory folder, never
  synced. One row per moment (app, bundle id, window id and title, page, first and last seen); a
  page is kept without its query, fragment or sign-in, which can hold a token or a search; an
  unchanged window seen again extends its moment. Its words are in an FTS5 table of the `trigram`
  tokenizer (bundled SQLite 3.54.1): any three characters are found inside a word, Korean included;
  one or two characters use `LIKE` on the same table, and a Korean particle is taken off a query
  word (가격은 looks for 가격). A moment is kept 7 days after it was last on screen: never answered
  past that and deleted every hour, on or off. Deleted rows are overwritten (`secure_delete`,
  FTS5 `secure-delete`); forgetting everything rebuilds the file.
* **Bridge.** `seen.status`, `seen.search`, `seen.forget` (`minutes` or `all`) and `seen.show`, for the
  desk alone (`forbidden` to every other caller). A hit names `at`, `until`, the app, the window,
  the page without its query, the words found, the words around them and the money nearest to them;
  `cheapest` names the lowest when places differ in one currency.
* **Take me there.** `seen.show` acts for the person through the core's one `Control`: the window
  raised while it still shows its title, else its page opened again (http and https only) in the
  browser it was seen in, where it is signed in (`open -b`; the default browser elsewhere), else a
  window of its app with that title, else the app.
* **Eris.** Desk commands `desk.eris.seen.find` (read only), `.go`, `.forget` (irreversible: an
  agent's call waits for the person), `.stop`, `.status` and `.settings`, with words in the six
  languages. "Stop remembering" and "forget the last ten minutes" (digits or number words, in the
  six languages) are read before her brain. What Eris keeps lists the store, to open and erase.

### Consequences

* Good, because "그 가격 어디서 봤지?" is answered from words kept on this computer, with the place, the
  time, the difference and a way back, and nothing is read until the person asks for it.
* Good, because the reading reuses the drivers and the attention thread's cheap reads; an unchanged
  window costs a window list and an input age every 2 s.
* Bad, because an app that exposes little Accessibility text (some Electron apps, Chrome until its
  accessibility is on) is kept as little more than its title.
* Bad, because a private window is told by heuristics: a browser that marks it neither in its title
  nor in its toolbar is read. Listing the browser is the person's way out.
* Bad, because text that changes without input (a chat window left in front) is read again only
  when its title changes or after the person's input.
* Owed: the battery and CPU cost. Measure on an Apple silicon laptop on battery, 30 minutes of
  ordinary browsing, mail and chat, with the setting off and on, back to back: the desk's CPU time
  and energy (`powermetrics --samplers tasks`, Activity Monitor's energy impact), the reads per
  minute and their time, and the store's size. No limit above is tuned until then.

## More Information

* Issue #1737
* `specs/bridge/v0/seen.schema.json`, `crates/desk-memory/src/seen/`, `crates/desk-core/src/seen/`,
  `crates/desk-core/src/core_seen.rs`, `packages/runtime/src/seen/`,
  `packages/runtime/src/settings-ui/eris-seen.ts`
* `docs/ko/desk-structure.md`'s section on Eris's memory and the desk's privacy should name this
  store when it is next revised.
