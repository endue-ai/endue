---
status: accepted
date: 2026-12-12
decision-makers: Team endue
---

# One registry of everything Eris keeps, to see and erase

## Context and Problem Statement

What Eris keeps about the person sits in many local stores (#1320, JV-23 of epic #1289): memory
facts and episodes in the core's memory, conversations and hand-offs in the core's files, her name's
sayings and paired phones in the core, chosen shortcuts and taught phrases in settings, and a dozen records the
runtime keeps in the shell storage (the feed, habits, pace, briefings, promises, quality counts,
closed windows). Each lane added its own; none could be seen or erased in one place, and a new one
could land without anyone noticing. How does the person see and erase all of it, and how does the
list stay complete?

## Decision Drivers

* One place the person reads in plain words, with sizes and when each was last written.
* Erasing one store, or all of them, really erases: a running module must not save its old copy
  back.
* Erasing everything is hard to undo, so it takes the on-screen number (tier 3), asked by Eris and
  answered in words, never a button alone.
* No new bridge contract unless a store has no way to be read or erased (the lessons did, below):
  data stays local, and endue AI's own data is out of scope.
* A store added later fails a test until it has an entry, and the list serves the later endue AI
  integration.

## Considered Options

* A registry in the runtime (`packages/runtime/src/keeps/registry.ts`) that names each store, where
  it lives and what erases it, read and erased through bridge methods that exist, with a test that
  scans for new stores.
* A core service (`keeps.*` on the bridge) that owns the list and erases each store itself.
* One page per store, left to each lane.

## Decision Outcome

Chosen: the registry in the runtime. Every store is reachable from the desk already, so no spec
changes, and the list sits next to the shell storage keys the runtime writes.

* **The registry** lists 18 stores: facts, episodes (`memory.list` / `memory.forget` by kind),
  what she learned (`memory.lessons.list` / `.forget`, see below), conversations
  (`brain.conversations.list` / `.delete` each), hand-offs (`brain.delegations.list` / `.clear`,
  their local run links and the cut turn told), her name as the person says it (the core's
  `audio.wake` sayings / `audio.wake.forget`), paired phones (`phone.status` / `phone.unpair`),
  timing notes (`attention.notes` / `attention.forget`, #1312), chosen shortcuts
  (`endue.shortcuts.chosen`), taught phrases (`desk.eris.protocols`, ADR 0622), the person's own
  words (`desk.eris.words`, ADR 0696), and the shell stores: feed, habits, pace, briefings,
  promises, quality counts (`eraseMetrics`, ADR 0666) and recently closed windows.
  Settings, routines, app data, endue AI and Studio data are not what Eris keeps and are listed
  with why.
* **Complete by test**: `keeps/registry.test.ts` scans the runtime's sources for every
  `storage.set(` key and reads every bridge method ending in `.forget`, `.delete`, `.clear`,
  `.remove`, `.unpair`, `.erase` or `.purge`; each must be a store's or have a reason. The voice
  print (#1284) adds its entry with the PR that lands it. The scan cannot see a store with no
  bridge method at all, which is how the lessons were missed at first (below).
* **Last written**: the shell storage keeps no times, so the desk wraps it once where it makes its
  context (`keeps/written.ts`): every write stamps its key, kept under `keeps-written`. Core stores
  give their own times (a fact's edit, a conversation's update, a phone's last request).
* **The restart rule**: a shell store a running module holds in memory is set to null and its key
  is not written again until the desk restarts, so the old copy cannot be saved back; the page says
  the store goes fully at the restart. The quality counts erase at once. Forgetting her name turns
  Listening off until she learns it again.
* **Erasing**: one store asks once more on the page; everything is a tier 3 question in Eris's
  queue (ADR 0621), answered by the number she shows, said, or typed in the page's field.
* **Seen** in Settings › Eris voice › What Eris keeps (`desk.eris.keeps.read`, offered to agents
  read-only; `desk.eris.keeps.erase` and `.asking` for the person alone). "나에 대해 뭘 알아?" is
  answered on the desk by counts, never reading a fact aloud, and opens the page. "그거 잊어"
  forgetting the fact kept last is ADR 0619's.

### What she learned (#1383)

desk-memory's lessons (ADR 0443: words she heard wrongly and what was meant, phrases the person
named, ways that worked for a verb in an app, choices the person keeps making) had no bridge method,
so the first registry could not reach them and "erase all" left them. Two methods were added to
`specs/bridge/v0/memory.schema.json`, under the permissions `memory.list` and `memory.forget`
already use: `memory.lessons.list` answers every lesson that stands and is not forgotten, believed
or not (a lesson no longer believed is not used, but it is still kept); `memory.lessons.forget`
forgets one lesson or all (of one kind). A forgotten lesson keeps a tombstone (id, kind, key, who
and when) so a merge with another computer forgets it there too, and this computer's file is
compacted after, so no older version still holds what was learned. Path scores (`MemoryScore`)
stay out: they rank ways to do a verb in an app and hold no words of the person.

### Consequences

* Good: one page and one list; a new store with a shell key or an erasing method cannot land
  unseen; the only wire change is the two lesson methods.
* Good: erasing is real even while modules run, without a forget hook in each of them.
* Bad: after erasing a held store, new writes to it wait for the restart (a promise made in
  between lasts only until the desk quits). A module can add its own forget later to drop that.
* Bad: the scan reads source text; a key written through a computed name would slip by. The test
  fails on a write it cannot name rather than pass it.
