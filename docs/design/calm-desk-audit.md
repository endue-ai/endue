# Calm desk audit

Where the desk breaks the five rules of ADR 0699 today (main on 2026-12-12). Fix one entry per change
and strike it here when it lands. Paths are where the question is asked.

## Rule 1: one decision, one recommendation

| Where | Now | To do |
| --- | --- | --- |
| `apps/permissions` prompt | Done (ADR 0636): Always allow (recommended), Allow once, Don't allow | — |
| `apps/permissions` approval card | Done (ADR 0641): Allow for this conversation (recommended), Allow once, Deny | — |
| `packages/runtime/src/eris/local-voice.ts` voice offer | Later, Download (primary), Never ask: three | Mark Download as recommended in words |
| `packages/runtime/src/settings-ui/keyboard.ts` shortcut conflict and restore | Its own `settings-button` row | Not yet checked against rule 1 |

## Rule 2: tell and undo, rather than ask

`confirm()` call sites, about 35 (`git grep "confirm("` in `apps`, `packages/runtime/src`). The verdicts
come from what each guards; the git-studio ones still need a read each. Those marked **undo** change something the app can take back and
should act at once with an Undo line; **keep** ones guard what cannot be taken back.

| Where | Asks before | Verdict |
| --- | --- | --- |
| `apps/agents/ui/studio-actions.js:137` | Disabling an agent | undo (enable brings it back) |
| `apps/api-studio/ui/view-collections.js:110` | Deleting a request or folder | undo (keep the removed node for the session) |
| `apps/api-studio/ui/view-side.js:239` | Clearing the history | undo |
| `apps/api-studio/ui/env-pane.js:100` | Removing an environment | undo |
| `packages/runtime/src/settings-ui/keyboard.ts:161,202` | Restoring shortcuts, replacing one | undo |
| `apps/git-studio/ui/actions-history.js` (8), `actions.js` (4), `actions-undo.js`, `commands-write.js`, `studio.js` | Resets, rebases, force pushes, discards | Read each: git-studio already has `actions-undo.js`; what its undo covers becomes undo, the rest keep |
| `apps/git/ui/discard.js:59`, `actions.js:254` | Discarding changes, force push | keep (lost work, remote history) |
| `apps/database/ui/execute.js:96`, `auth/review.js:43`, `copy-size.js:42` | Running statements, granting, a large copy | keep |
| `apps/docker/ui/actions-base.js:79`, `drop.js:98` | Removing containers and images, where a drop goes | keep; the drop target could be a choice instead of a question |
| `apps/android-emulator/ui/tools.js:120,135,184` | Restoring and replacing a snapshot, power | keep restore and replace; power off is undo (power on) |
| `apps/local-models/ui/measure/measure.js:135` | A long measurement | keep (time) |
| `apps/ports/ui/stops.js:257` | Stopping a process | keep (its state is lost) |
| `packages/runtime/src/eris/protocol-run.ts:121` | A critical step of a protocol | keep |

## Rule 3: Eris carries the state

| Where | Now | To do |
| --- | --- | --- |
| The shell's toasts and notices | Not yet checked | Where her line already says it, show the notice only when her voice is off |
| Error lines | Recorded in her voice for en and ko (ADR 0697) | Record ja, zh, fr, de when the local voice speaks them |

## Rule 4: one material

| Where | Now | To do |
| --- | --- | --- |
| `apps/onboarding` | Done (ADR 0605, #1385) | — |
| Modal dialogs: `packages/runtime/src` (4), `apps/ports`, `apps/calendar`, `apps/image-studio`, `apps/astronomy`, `apps/android-emulator` | Each draws its own dialog | One dialog from the design system, actions as in rule 1 |

## Rule 5: motion from its own place

| Where | Now | To do |
| --- | --- | --- |
| `apps/onboarding` switch-on | Done (#1269) | — |
| Panels and popovers across apps | Not yet checked | Each popover enters from its anchor's edge |
