# apps/onboarding

The first run, scenes 1–10 of `docs/ko/first-run-scenario.md`, as a built-in UI app on an `overlay`
surface. It closes itself when it is done.

| Scene | What happens | File |
| --- | --- | --- |
| 1 Arrival | Warp, a count of three, a floor of points unfolding, a beam that lands as a spark, points of light settling onto her outer shell as her shells of dots open (the shell's Eris, ADR 0605); Web Audio cues | `ui/arrival.js`, `ui/sound.js` |
| 2–4 | Greeting; the microphone, asked of the person (Use my microphone, Not now) and only after a yes of the desk (`perm.request`, "Waiting for your approval" while it asks), so she says she listens only after both; then, where the desk tells what is here, a question of its own (ADR 0997): a card of what she switches on (and the walk through the system's permissions after it, ADR 0813; and the developer tools the desk lacks, whose review Settings › Apps › Market opens after the first run, #1845), kept by "Start as suggested" or turned off by "Switch nothing on" (`desk.setup.*`, ADR 0809); her name kept on, it said three times, a dot for each (`desk.setup.learn`, ADR 0810). The person's name is not asked: endue ID gives it | `ui/meet.js`, `ui/setup.js`, `ui/wake.js` |
| 5 | endue ID at auth.endue.ai (ADR 0111), its "ID" the purple ID mark (`chart-4`, `ui/id-mark.js`): the web's entry with Sign in, Create account, its note and Skip for now in one block; `account.signIn` opens the browser, the code waits with Open browser again and Cancel, `account.changed` ends it; every failure worded with a retry | `ui/account.js`, `ui/sign-in.js` |
| 6–7 | The desk switches on as the shell draws it (mode, desktops 1·2·3, the left bar, the right rail, Eris's place left of the talk line): each piece comes in at its place out of its edge, sharpening, its outline lit once in her gold, and so does each agent; source cards (icon, what she would see, Connect/Connected) choose sources, a second press takes one back (stub: sample data, said so); under them a search of this computer (`search.system`) connects more files and folders to the rail; Tin and Seed join and speak, Muse waits | `ui/desk.js`, `ui/boot.js`, `ui/boot-frames.js`, `ui/sources.js`, `ui/find.js`, `ui/icons.js` |
| 8–10 | The first task, typed or said into the frame's talk line (examples are chips above it), builds a screen (sample data, or `brain.say`); an overlap is answered in its card; the layout is named in the same line, into the dock; Eris settles into her place left of it | `ui/work.js`, `ui/panels.js`, `ui/line.js`, `ui/rise.js` |

`ui/director.js` holds the timeline, soul text and voice, questions, poses and the store; `ui/fit.js`
fits the stage to the window from 1024×500 up (the orb gives way; the caption, cards and choices keep
their size, also when Eris stands up or aside); `ui/flow.js` the scene order (Skip intro asks for the
microphone and the card before the first task; outside the US, or after Skip for now, the agents scene
is left out); `ui/script.js` every line and time; `ui/samples.js` the sample data. Every control is the
design system's (`.desk-btn`, one filled a question; chips, switches, badges, stages).

Offline sign-in offers Continue offline. A typed task waits for reconnection or lets the person choose a
local example. Choosing the example cancels the pending send. An unanswered voice prompt nudges once
after 8 s, and three failed sign-ins add a help line. Progress is kept with `store.set("first-run", …)`
at every scene from the microphone on, so a first run that was quit resumes there ("Where were we?"); a
finished one only greets by the hour ("Morning, <endue ID's name>.", Afternoon, Evening) after a 1.2 s
assembly. Layouts are kept under `layouts.endue`. Reduced motion leaves out the warp and the floor and
uses short fades. Every word is in `messages/<lang>.json`, six languages (`ui/words.js`, ADR 0446). Eris
speaks through bundled Qwen3-TTS Aiden recordings, `ui/recordings/<lang>-<id>.wav`
(`scripts/eris-voice/record.mjs`); a line with a name, and her greeting's E. R. I. S., is recorded
without it. A recorded line lasts as long as she says it, with a breath after it, and her body moves
with the clip as it is heard, a pulse a syllable and her rings with its loudness (`ui/voice-line.js`,
`ui/recordings/clips.js` by `node scripts/eris-clip-times.mjs`). With the microphone on, each question
listens through the Mac's on-device recogniser (`ui/hear.js`): words fill the talk line, her cloud
carries the voice in, the final words answer. `ui/progress.js` is the five stages along the top. The Mac
can play a bundled line through `desk.eris.play-recording` before the first browser gesture.

Not yet: the connectors, later-visit introductions. Every colour, font, size, radius and duration comes from the theme's `--desk-*` tokens; Eris's orb takes
the `eris*` tokens through `eris/soul-text.css`, the agents the category colours `chart-2`, `-6`, `-5`.
Test: `pnpm exec vitest run apps/onboarding`; `just test-e2e e2e/onboarding.spec.ts e2e/first-run` (tour,
layout, an offline first install through completion); `just perf-opening` (the opening frame time).
