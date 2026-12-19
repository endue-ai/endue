# endue.replay

Watch again what Eris did on the computer (ADR 0831). Each errand she does on the computer keeps
pictures of the windows she worked in, before and after each step, on this Mac for 7 days. This app
plays them at 1×, 2× or 4×, jumps to a step from the list, outlines what each step changed, and hides
email addresses and amounts while "Hide" is on. "Save a video to share" writes an MP4 to the Movies
folder, hidden as the page shows it.

## Commands

| Command | Does |
| --- | --- |
| `endue.replay.open` | Shows the window on a replay by its id (the turn it served), or the newest |

The task panel's Replay button on an errand runs it with the errand's turn.

## Calls

`computer.replays.list`, `.get`, `.frame` and `.export` under `computer:see`; `desk.apps.open` to show
its window; `ui:notify` is declared for the saved video's notice.

## Testing

`pnpm exec vitest run apps/replay`: `player.test.ts` (time line, speeds, steps, mark, masks, saving),
`manifest.test.ts`, `messages.test.ts`, `theme.test.ts`.
