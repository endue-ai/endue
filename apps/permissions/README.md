# apps/permissions

The person's side of the permission engine, in the community folder format and on the public bridge
API only. Its one surface is a hidden overlay, never a window (ADR 0190): each `perm.prompt` shows it
in front of everything, whole at any size, with the keys; the answer goes back with `perm.answer`. An
agent's irreversible call (`perm.approval`, ADR 0078) is Eris's question, answered in words (ADR 0621);
with the setting `approval-cards` on it gets a card too (`perm.approve`). A card answered elsewhere or
withdrawn leaves with `perm.settled`. The overlay shows one card at a time, hides when the queue
is empty, and restores pending cards after a reload. Opened by the person (the palette, Eris), it lists every caller's grants, grouped by caller, to revoke;
the brain's agents (`agent:<id>`, ADR 0072) under their own Agents heading; and this session's
refusals, which the core keeps (CORE-03), each with Allow (`perm.grant`) to take it back.

| Permission | Why |
| --- | --- |
| `perm:manage` | `perm.list`, `perm.revoke`, `perm.grant`, `perm.prompt` and `perm.answer`, `perm.approval` and `perm.approve` |
| `events:subscribe` (`perm.changed`, `log.entry`), `log:read` | Refresh when any grant changes; hear what confined processes were refused on the `perm` log (ADR 0505) |
| `app:manage` | Name callers by their manifest name and kind; without it, ids stand in |

| File | Purpose |
| --- | --- |
| `ui/describe.js` | Permissions, scopes, durations and callers in words; which requests are broad |
| `ui/model.js` · `ui/approval.js` | The grant list and the prompt; the approval card, then what a write did |
| `ui/refusals.js` | This session's refusals and confined processes', kept across a reload, with Allow |
| `ui/overlay.js` | When the overlay shows, hides and shows the list |
| `ui/controller.js` · `ui/asked.js` | Bridge calls and events, the card queue, Escape; Eris asks approvals, Review runs `desk.eris.ask-now` |
| `ui/view.js` · `ui/arming.js` · `ui/main.js` | The DOM (dialogs, the list, a status live region); a card's arming delay; mounting |

A request is broad (CORE-03) when it names a shell or interpreter in `proc:spawn`, a host wildcard over
a top-level domain, a file scope over a disk or the home folder, every command, every app's
settings, or `perm:manage`. A prompt has three answers (ADR 0636): Always allow, marked
recommended and first unless the request is broad, Allow once, and Don't allow. Focus starts on Don't allow, and for 500 ms after a card shows no key
answers it (ADR 0335); Tab stays inside the card; Escape refuses, denies or closes. A press beside a
card does nothing. When the core offers the parent folder (a caller's third folder under it), "Allow all of <folder>" grants that instead (`parent: true`). The
approval card offers "Allow once", "Allow for this task" (only in a turn) and "Deny" (focused); after
an allowed write, the path, the size and Undo once the core says `undoable` (`cmd.undo`, #276).

```bash
pnpm exec vitest run apps/permissions
cargo run -p desk-cli -- app validate apps/permissions
```
