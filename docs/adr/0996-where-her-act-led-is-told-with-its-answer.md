---
status: accepted
date: 2026-12-25
decision-makers: Team endue
---

# Where her act led is told with its answer, so that she need not read it back

Beside [ADR 0615](0615-the-persons-line-carries-the-app-in-front.md), whose rules for what a line tells of the app in
front hold here too, and [ADR 0993](0993-her-check-brings-her-answer-and-ends-the-request.md), which spares the answers
after the last act.

## Context and Problem Statement

"Go to korail.com in Chrome" is one act. Its answer says that the keys were pressed and that the window changed, not
what came up. So her brain reads the browser's tabs next, and only then checks and answers: in the log of a Mac
`desk.browser.tabs` came right after `endue.computer.do` in four of the five requests that acted, and one answer of the
brain takes 4.4 seconds in the middle there. The desk reads the title and the address of a window in a fraction of that.
How does she know where her act led without asking?

## Decision Drivers

* No answer of the brain that only reads what the desk could have told
* She never says that a page is open which has not come up
* An act that nothing waits for stays as fast as it is
* Nothing is told that a line would not tell

## Considered Options

* The conversation reads the window after the last act of an answer, and tells it with that act's answer
* The Computer app tells it, as part of what its commands answer
* The tools only say that there is no need to read back
* The desk runs the reading that she is likely to ask for, and gives both answers

## Decision Outcome

Chosen option: "the conversation reads the window after the last act", because only there is it known that her brain
waits for nothing else. In the app every act would wait for its page, also the ones that a plain line runs with no brain
and those with more to do behind them, and `specs/bridge` would change. Saying that she need not look leaves her to
claim what nobody saw. A reading run for her is one more thing she has to understand, and the tabs of a browser take
longer to read than its window.

* **What is told.** `shows`, in the answer of the act: `window`, the title as one line of 200 characters at most, and in
  a browser `page`, the address without its query. What a line does not tell of is kept out: password managers, the apps
  the person keeps out, all but the one window that agents are kept to (ADR 0900), and everything while `eris.context`
  is off. Then nothing is read either.
* **Of which acts.** Those that go somewhere by its name, `endue.computer.open`, `switch` and `do`, on the person's own
  line. Steps answer with a look already. After a press or typed text the desk cannot say whether a page is still to
  come. Of several calls in one answer it is the last one, a word on the way (`desk.eris.progress`) aside.
* **When a page has come.** An act that names a page is waited for, and so are `back` and `forward`. The desk reads the
  browser's address before the act, and every 100 ms after it. The page asked for has to show for 100 ms. Another page
  than the one left, as after words that are looked up or a sign-in that comes first, has to show for 400 ms. Where the
  desk knows less, in a browser that has just started and may first show the pages it had open, or one that tells no
  address, it is a second. The wait ends after 2.5 seconds, or with the turn.
* **A page that has not come** is told with what shows in its place and a note: look again before you say it is there.
* **An app that was opened** is told once its window shows, or after a second without one. Every other act is read once.
* **The tools say so.** The descriptions of the three end with one sentence: what `shows` is, and that there is no need
  to read it back. It is the same for every line of the person, so that the brain reads them from its cache.
* The time is the part `led` of the turn's log, inside `tools`.

### Consequences

* Good, because a request that opens a page costs one answer of the brain less, for the moment the page takes to come.
  She had to wait for that anyway, or read the page before it.
* Good, because she knows of a page that did not come, or of a sign-in that came first, before she says it is open.
* Good, because it holds for every brain, and also where the decision model judges the turn (ADR 0801).
* Bad, because a page that ends at the very address it left, with nothing else seen in between, waits 2.5 seconds and is
  said not to have come. She then looks, as she does now.
* Bad, because of a page in a browser that the desk does not know by its name (`seen/kept_out.rs`) nothing is told, and
  it knows none on Linux and Windows.
* Neutral, because whether a brain reads back all the same is hers to choose. The log tells: `desk.browser.tabs` right
  after `endue.computer.do` or `open`.

### Confirmation

`crates/desk-core/src/eris_led_tests.rs` (addresses as people write them, how long each thing has to show);
`crates/desk-core/tests/eris_led.rs`: `pages` (a page after the one before it and an empty tab, one that leads on, words
that are looked up, one that is there already, one that ends where it began, `back`, a busy browser, one that has just
started, one that tells no address, a page that never comes, a stop while it is waited for), `windows` (an app whose
window comes late or not at all, one reading where nothing is to come, only the last act of an answer, long titles and
hidden characters), `kept` (acts that led nowhere, apps and windows a line does not tell of, the switch off, a desk with
no computer, a line that an app says).
