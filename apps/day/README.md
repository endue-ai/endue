# endue.day

The Today card (ADR 0813): a small window of the person's day, read from the desk's index under the
app's own `data:read` grant. It shows the date, where the day was read from, today's events with
whether any overlap, the open tasks due by tonight (late ones first) and the unread messages, newest
on top; each part shows four rows and counts the rest. A part whose kind the index holds nothing of
offers its connection (`desk.connectors.open { kinds }`); "See all" opens the desk's full Today view
(`desk.today.open`). It reads again when the index changes, when its window is looked at again and
when the day turns over.

The desk opens it by itself once each morning, and the first time at any hour
(`packages/runtime/src/day/morning.ts`); the footer's switch is `desk.day.morning { on }`.

| File | What it holds |
| --- | --- |
| `ui/day.js` | the reads and what the card makes of them (pure but for `data.query`) |
| `ui/view.js` | the page: date, sources, a hairline list per part, the footer |
| `ui/card.js` | when it reads again, and its buttons |

## Testing

`pnpm exec vitest run apps/day/`: `day.test.ts` (the reads), `card.test.ts` (the page on the SDK's
test host), `manifest.test.ts`, `messages.test.ts`. The morning opening:
`pnpm exec vitest run packages/runtime/src/day/`. In the browser:
`node scripts/e2e.mjs test packages/runtime/e2e/day-card.spec.ts`.
