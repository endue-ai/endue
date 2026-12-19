---
status: accepted
date: 2026-12-19
decision-makers: Team endue
---

# Crash reports go to endue once the person allows it

Supersedes [ADR 0007](0007-opt-in-crash-reports.md) (Sentry, opt-in, off by default): the reports
stay opt-in and off by default, and go to endue's own platform instead of Sentry. Builds on
[ADR 0187](0187-a-start-names-a-run-that-did-not-quit-the-apps-it-holds-and-the-settings-it-skips.md) (the `exit` report) and
[ADR 0795](0795-eris-knows-her-build-and-the-computer-it-runs-on.md) (what the computer is, without
naming it).

## Context and Problem Statement

Every crash leaves a redacted report in `<data>/crashes`, and the next start shows a card for it:
"A report is kept on this computer. Nothing was sent." The team learns of a crash only when someone
copies that report into an issue, so most crashes are never seen, and a report says nothing about the
computer (its OS version, model, memory or free space) that would explain it. How do reports reach
the team, with what the computer is, without breaking the promise that nothing leaves the computer
unless the person says so?

## Decision Drivers

* Nothing leaves the computer before the person allows it; the README's promise holds
* After one yes, no more questions: every new report goes by itself, and a report that could not go
  goes later
* What the computer is travels with the report, never who the person is or which computer it is
* The platform stores each report once, however often the desk tries
* No new vendor or SDK in the desk; the platform already takes the web's events

## Considered Options

* Sentry, opt-in and off by default (ADR 0007)
* endue's platform, asked once on the crash card, then automatic
* endue's platform, on by default with an opt-out
* Ask on every crash card

## Decision Outcome

Chosen option: "endue's platform, asked once on the crash card, then automatic", because it keeps the
promise and still sends every report after the first yes.

* The crash card offers "Send reports automatically". The answer is kept in `crashes/.upload`; from
  then on the report the card showed and every newer one are posted to the platform's
  `POST /api/v1/crash-reports` (`specs/crash/v0`): at start, after a report from the window and right
  after the yes. A report the person never saw before saying yes stays on the computer. "Stop
  sending" on a later card turns it off.
* A report carries a random `id` and the body a random install id (`crashes/.install`); the platform
  stores a report once by its id. The desk sends no account.
* A report carries `device`: the OS and its version, the model, the chip, its cores, the memory
  installed and in use, its pressure, the time since start, the load and the free space of the home
  folder's disk. The computer's name, serial number, addresses and the person's account stay out
  (ADR 0795), as every path under the home folder already does.
* A 2xx marks the report sent; a 4xx other than 404, 408, 425 and 429 marks it refused and it is not
  tried again; anything else, a 404 from a platform that does not take reports yet among it, leaves
  it for the next try.

### Consequences

* Good, because the team sees crashes with the computer they happened on, and the person is asked once.
* Good, because the reports are in the platform the team already runs, behind its gateway's rate limit.
* Bad, because opt-in still sees fewer crashes than opt-out would, so beta promotion (ADR 0007's
  condition on new crash signatures) sees a smaller sample.
* Bad, because the platform now keeps reports: it needs a retention rule, and a way to read them, of
  its own.

## More Information

`crates/desk-crash` (`upload.rs`, `device.rs`), `crates/desk-boot/src/crash_upload.rs`,
`desktop/desk/src/crashes.ts`, `specs/crash/v0`. The design document's section "결정" in
`docs/ko/desk-structure.md` still names Sentry and should follow this page.
