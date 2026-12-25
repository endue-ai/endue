---
status: accepted
date: 2026-12-24
decision-makers: Team endue
---

# An app Eris makes reaches what the person allows in one review

Amends [ADR 0807](0807-eris-makes-apps-and-sketches-with-the-desks-own-tools.md) (Eris makes apps
and sketches) and [ADR 0947](0947-an-app-eris-makes-declares-commands-its-own-page-answers.md) (an
app Eris makes declares commands its own page answers). Follows
[ADR 0260](0260-an-app-is-asked-only-for-what-its-manifest-declares.md) (an app is asked only for
what its manifest declares), [ADR 0917](0917-a-permission-prompt-has-two-answers-and-allow-lasts.md)
(one lasting Allow), [ADR 0464](0464-eris-asks-only-before-what-matters.md) (what waits for the
person, by approval level) and [ADR 0268](0268-an-agent-runs-an-installed-apps-commands-without-a-question.md)
(an agent runs an app's commands that are not irreversible without a question).

## Context and Problem Statement

An app Eris makes reaches nothing but its own store: its page has no network (the scheme's CSP), it
declares no permission, and every save takes back what it was given (ADR 0807). That keeps it safe
and keeps it small. A weather board needs a forecast service, a day planner needs the calendar, a
note tool needs a file. The person should be able to let a made app reach those, knowing exactly
what it reaches, without Eris deciding it for them.

## Decision Drivers

* The person decides, once per version, at every approval level; Eris never grants it
* A made app may ask for little, and the core refuses the rest whatever the runtime sends
* What reaches outside waits for the person when an agent runs it
* A made app with nothing declared keeps working as it does

## Considered Options

* Three things, confirmed in one review after each save
* Any permission, asked one question at a time as for a market app
* No permissions: made apps stay inside their own store

## Decision Outcome

Chosen option: "Three things, confirmed in one review after each save", because it gives made apps
what they most need while the core keeps the list short and the person answers once for all of it.

**What she may declare.** `desk.eris.app.make` and `desk.eris.app.edit` take `permissions`:

* `calendar`: `read` is `data:read` of kind `event` from `desk.calendar`; `change` adds `cmd:invoke`
  of `desk.calendar.save`.
* `files`: `read` is `fs:read` of `/**`; `change` adds `fs:write` of `/**`. Neither is granted by a
  review: a file is reached only once the person picks it in the app's file dialog.
* `hosts`: up to eight host names, each with an optional port, as `net:fetch`. No `*`, no address
  written as the host, no `localhost`.

`make` on an app she made before keeps its permissions when the call names none, `{}` takes them
away, and `edit` takes the whole set, alone or with edits. A sketch takes none.

**What the core takes.** `app.save` refuses a saved app whose `permissions` are not exactly those
shapes (each at most once, calendar change with calendar read, files change with files read), and
any `imports`, and saves nothing. A made app's `net.fetch` reaches only public addresses: an
address written as the host, `localhost`, and a name or redirect that resolves to this computer, a
link-local or a private address are refused before connecting, and each redirect is checked
against the declared hosts as before. Through a proxy, the name is resolved before the request
goes out; the proxy itself may be on the local network.

**Its commands, once it reaches outside.** An app that may reach hosts, change the calendar or
change files marks each command `readOnly` or `irreversible` with risk `send`, which the review
lists; `app.save` refuses one that is neither, both, or another risk. Whatever the page registers,
the core takes the marks from the saved manifest: a command it does not mark `readOnly` is
irreversible, so an agent's call of it waits for the person as the approval level says (ADR 0464).
An app that only keeps its own data, reads the calendar or reads picked files keeps ADR 0947's
commands, with neither mark.

**One review.** The first time a made app asks for a permission it declares after a save, the
Permissions app shows one review instead of a question per permission: each permission in words,
marked new or the same as the version last allowed; one sentence naming the hosts where what it
reads can be sent, when it reads events or files and reaches hosts; and its commands, each one that
only reads or one that waits for the person. Don't allow is the default. The review is a
`perm.prompt` with `review` (`specs/bridge/v0`), so only a holder of `perm:manage` answers it; no
approval level skips it, and no agent answers it.

* **Allow** grants each declared permission but files as a lasting grant (ADR 0917), and the core
  keeps the answer and what it allowed in `.reviews.json` of the local apps folder, so it stands
  after a restart. It stands only while the app holds those grants: revoking one brings the review
  back at next use. The next save takes the grants back and resets the answer; the next review
  marks what is unchanged as not new.
* **Don't allow** grants nothing. The app's requests are answered `review-refused`, without a
  question, until the next save, also after a restart. It is not listed among the refusals to take
  back in the Permissions app: Settings › Apps shows the app's review again (`app.review`, which
  needs `app:manage`), and the person's answer there replaces the last one. `app.review` does not
  reset a refusal by itself; Don't allow there takes back what an earlier Allow gave.
* **Files** are refused to `perm.request` (`chosen-only`). `dialog.open` and `dialog.save` wait for
  the review, then give the picked path for the session (`grant_chosen`); a made app that declares
  no files gets no dialog.

**Eris's call stops at the review.** When an agent invokes a command of a made app whose review
waits, the core does not run it: it answers that the app waits for the person's review, in the
desk's language, and puts the review in front of the person. After Don't allow, it answers that
the person did not allow it and that Settings › Apps shows the review again. Once allowed, the call
runs as the command's marks say.

**The page.** The page's `desk` object gains `fetch(url, init)`, `events({ from, to })`,
`saveEvent(change)`, `pick({ save })`, `read(path)` and `write(path, text)`. Each makes one bridge
call under the app's own grants; `fetch`, `events` and `saveEvent` ask for their permission first,
so the first use after a save brings the review. A refusal throws plain words in the page's
language. The page keeps the scheme's CSP and reaches the network only through `desk.fetch`.

### Consequences

* Good, because a made app can read a forecast, the person's day or a file they pick, and the
  person sees all of it in one place before anything is reached.
* Good, because the core refuses anything else, and its marks, not the page's, decide what waits.
* Good, because a made app with nothing declared, and every app that is not made, is unchanged.
* Bad, because every save asks again; an edit that changes only the page still brings the review,
  with everything marked as before.
* Bad, because a made app cannot reach reminders, other connectors, the network beyond eight names,
  or a folder the person has not picked in this session.
* Neutral, because ADR 0947's "a read-only mark comes with permissions" is now so: a made app that
  reaches outside marks its commands, and only then.

### Confirmation

* `crates/desk-core/tests/app_save_reach.rs`: the shapes `app.save` takes and refuses, the marks,
  and a manifest edited on disk that never reaches this computer.
* `crates/desk-core/tests/app_review.rs`, `app_review_files.rs` and `app_review_commands.rs`: one
  review, Allow and Don't allow after a restart, a save and `app.review` asking again, a revoked
  grant bringing it back, no approval level and no agent answering it, files only through the
  dialog, an agent's call stopping at the review, and the core's marks over the page's.
* `crates/desk-sys/src/net/public.rs` and `crates/desk-sys/tests/net_public.rs`: the public-only
  fetch refuses this computer and private addresses, by name and by redirect, before connecting.
* `packages/runtime/src/eris-make/made-permissions.test.ts`, `commands.test.ts`, `specs.test.ts`
  and `page-permissions.test.ts`; `apps/permissions/tests/app-review.test.ts`;
  `packages/runtime/src/settings-ui/apps-review.test.ts`.

## Pros and Cons of the Options

### Three things, confirmed in one review after each save

* Good, because the person answers once, for a list short enough to read.
* Bad, because a save always asks again.

### Any permission, asked one question at a time as for a market app

* Good, because it is the path every other app takes.
* Bad, because a made app is written by Eris in the moment, with no market, signer or notes behind
  it, and a question per permission hides what the app reaches as a whole.

### No permissions: made apps stay inside their own store

* Good, because nothing changes.
* Bad, because the apps people ask Eris for most need the calendar, a file or a service.

## More Information

Issue #2016.
