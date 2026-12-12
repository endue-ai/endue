---
status: accepted
date: 2026-12-12
decision-makers: Team endue
---

# A calm desk: Eris speaks, and the desk steps aside

Generalises [ADR 0636](0636-a-permission-prompt-has-three-answers-and-recommends-always-allow.md)
and [ADR 0641](0641-an-agents-approval-card-has-three-answers-and-no-lasting-one.md) to every
interface of the desk, and follows ADR 0605 (the first run draws the desk as the shell does).

## Context and Problem Statement

The person found the permission cards unclear: four buttons of the same weight, none recommended,
refusal not set apart. The first run looked like a sketch, pieces formed in the middle of the screen,
and her voice did not match her body. The same habits show across the apps: about 35 `confirm()`
prompts, many for changes that could be undone, and rows of equal buttons. Each app decided alone.
What one idea should every screen of the desk follow, so new work is judged against it?

## Decision Drivers

- The person sees at once what is asked, what is recommended and what refuses.
- Fewer interruptions: a question only where the answer cannot be taken back.
- Eris is how the desk speaks; screens do not compete with her.
- One look across the shell and every app, so the desk feels like one product.

## Considered Options

- "A calm desk": five rules every screen follows, checked by an audit and, where they can be, by lints.
- Leave each app to its own judgement and fix complaints as they come.
- A visual refresh only (tokens and components), without rules for questions and motion.

## Decision Outcome

Chosen option: "a calm desk". Every screen follows these five rules.

1. **One decision, one recommendation.** A choice shows at most three answers. One is marked
   recommended and is the primary button; refusal is set apart at the end of the row and keeps the
   first focus where a stray Enter could cost something (ADR 0335). A broad or irreversible choice
   recommends nothing that lasts.
2. **Tell and undo, rather than ask.** What can be taken back is done at once, and a line at the
   bottom says what happened with Undo. A confirmation asks only before what cannot be taken back:
   sending, deleting for good, running code, spending money or time that cannot be had again.
3. **Eris carries the state.** Listening, thinking, a warning, a finished errand show in her body and
   a short spoken line where the person can hear her; badges, toasts and banners repeat only what
   must stay on screen. Her voice and her body keep one time (ADR 0605).
4. **One material.** Bars, panels and cards are filled surfaces with a hairline, line icons and the
   theme's tokens; no dashed outlines, no boxes inside boxes, no row whose buttons differ in height.
5. **Motion from its own place.** A piece comes in at its place, from the edge it stands on,
   sharpening; nothing forms in the middle of the screen and flies home. Reduced motion uses fades.

`docs/design/calm-desk-audit.md` lists where the desk breaks these rules today; each entry is fixed in
its own change, and the list shrinks as they land.

### Consequences

- Good: a single test for every new screen and review: does it follow the five rules?
- Good: fewer interruptions; a person learns one shape of question.
- Bad: apps that asked before reversible changes need an undo path first; until then they keep asking.
- Bad: rule 3 leans on her voice: a desk with her voice off must still show what changed.

## More Information

- Audit: [`docs/design/calm-desk-audit.md`](../design/calm-desk-audit.md).
- The rules sit beside `docs/design-system.md`, which says how screens look; this says how they ask,
  tell and move.
