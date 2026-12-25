# apps/permissions

The person's side of the permission engine, in the community folder format and on the public bridge
API only. Its one surface is a hidden overlay, never a window (ADR 0190): each `perm.prompt` shows it
in front of everything, whole at any size, with the keys; the answer goes back with `perm.answer`. An
agent's irreversible call (`perm.approval`, ADR 0078) is Eris's question, answered in words (ADR 0621);
with the setting `approval-cards` on it gets a card too (`perm.approve`). A card answered elsewhere
leaves with `perm.settled`; one shows at a time; what was asked before the page listened comes from
`perm.pending`. Opened by the person, it lists every caller's grants to revoke, the brain's agents
(`agent:<id>`, ADR 0072) apart, and this session's refusals (CORE-03), each with Allow (`perm.grant`).

| Permission | Why |
| --- | --- |
| `perm:manage` | `perm.list`, `perm.revoke`, `perm.grant`, `perm.prompt`, `perm.pending` and `perm.answer`, `perm.approval` and `perm.approve` |
| `events:subscribe` (`perm.changed`, `log.entry`), `log:read` | Refresh when any grant changes; hear what confined processes were refused on the `perm` log (ADR 0505) |
| `app:manage` | Name callers by their manifest name and kind; without it, ids stand in |

| File | Purpose |
| --- | --- |
| `ui/describe.js` | Permissions, scopes, durations and callers in words; which requests are broad |
| `ui/model.js` · `ui/approval.js` · `ui/work.js` · `ui/together.js` | The grant list, the prompt and the sheet; the approval card, then what a write did; why a command line of Eris's waits (ADR 0892); which requests share a sheet (ADR 0998) |
| `ui/refusals.js` · `ui/overlay.js` | This session's refusals and confined processes', kept across a reload, with Allow; when the overlay shows, hides and shows the list |
| `ui/controller.js` · `ui/approve.js` · `ui/asked.js` | Bridge calls and events, the card queue, Escape; an approval's answers; Eris asks approvals, Review runs `desk.eris.ask-now` |
| `ui/view.js` · `ui/list-view.js` · `ui/sheet-view.js` · `ui/dom.js` · `ui/arming.js` · `ui/main.js` | The DOM (dialogs, the list's and the sheet's rows, a status live region); a card's arming delay; mounting |

A request is broad (CORE-03) when it names a shell or interpreter in `proc:spawn`, a host wildcard over
a top-level domain, a file scope over a disk or the home folder, every command, every app's settings, or
`perm:manage`. A prompt has two answers (ADR 0917): Allow, lasting until revoked and recommended unless
the request is broad, and Don't allow. Focus starts on Don't allow, and for 500 ms after a card shows no
key answers it (ADR 0335); Tab stays inside the card; Escape refuses, denies or closes. A press beside a
card does nothing. When the core offers the parent folder (a caller's third folder under it), "Allow all
of <folder>" grants that instead (`parent: true`). The approval card offers Allow (recommended), the
longest answer the core offers (always, else the conversation, else once; never always for a shell),
and Deny, focused (ADR 0941); after an allowed write, the path, the size and Undo once `undoable`. A
caller's plain requests that wait together are one sheet (ADR 0998): a switch a row, "Allow all" or the
ones left on; never a broad one, a review or an agent's; fixed 2 s after it shows.

Test: `pnpm exec vitest run apps/permissions`; `cargo run -p desk-cli -- app validate apps/permissions`.
