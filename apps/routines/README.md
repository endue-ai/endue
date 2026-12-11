# Routines (`endue.routines`)

What Eris does by herself on this computer (ADR 0500, ADR 0501). A routine is a line Eris runs
while the desk runs: at times of the day in a time zone, every so many minutes, or when something
happens (matching mail or items, a calendar event coming up, a folder changing, a run or a program
ending). The window lists the routines with when each runs next or what starts it and what it
reads, with Run now, Pause or Resume and Remove; the calls a routine
held for the person, with Approve and Deny; and the recent runs with what Eris said.

Nobody approves for a person who is not there: what cannot be taken back is held, and the person
answers it here or from its notice. Everything goes through the desk's `desk.routines.*` commands
(`packages/runtime/src/policies/routines.ts`), which call the core's `routines.*`.

## Public API

- Command `endue.routines.open` opens the window (also an agent tool).
- The page calls `desk.routines.list`, `.add`, `.change`, `.pause`, `.remove`, `.run`, `.stop`,
  `.runs` and `.answer`.

## Test

```bash
pnpm exec vitest run apps/routines
```
