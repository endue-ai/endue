# apps/eris

Eris, the secretary. Built-in UI app in the community folder format.

| Path | Purpose |
| --- | --- |
| `ui/index.html`, `ui/main.js`, `ui/tabs.js` | The Eris surface, two tabs: Now (one status pose: idle, listening, thinking, done, heads-up, oops; the `state` command switches it) and Conversations; `endue.eris.conversations` opens the second at a conversation (`{ conversation: id \| "current" }`) |
| `ui/talk.js` | Talking to her (`brain:converse`): the typed line rises into her centre, the answer streams back as soul text under her while it is short (over 120 characters the history alone shows it), the offline line while the brain is unreachable (ADR 0014); Stop, in Send's place while she answers, or Escape in the field, stops waiting |
| `ui/conversation.js` | Now's selectable history: the last 50 lines of the conversation she goes on in, read from the core (`recall`), and the turn streaming in |
| `ui/store.js`, `ui/lines.js` | The core's conversations (`brain.conversations.*`, ADR 0506), the one history both Eris faces read (ADR 0575), and their lines as text |
| `ui/conversations.js`, `ui/retention.js` | The Conversations tab: newest first, search, open, Continue (`resume`), New, Export (Markdown or JSON through `dialog.save`), Delete after a confirm, and the retention setting. No field to talk in |
| `ui/context.js` | Explicit saved-file attachment from open text buffers; exact-path read permission, 16 KiB read and 3,000-character excerpt limits, removable before Send |
| `ui/soul-text.js` | Soul text: per-character timing from word start times (900 ms in, 35 ms apart, 1.6 s out with seeded 0–450 ms jitter), wisp, solemn and reduced styles, `wordsFromText` when there are no voice timestamps |
| `ui/orb.js` | The orb: core of light, body and Dysnomia, assembled on a timeline (full, arrival, quick 1.2 s, reduced); gestures: listen, flash, turn, shrink, heads-up (the gold face lifts) |
| `ui/voice.js` | Her voice in a plain page: a bright male system voice in the desk's language (Web Speech API, ADR 0446), or silence when there is none or the browser is automated; soul text keeps its own timing |
| `ui/hud.html`, `ui/hud.js`, `ui/hud.css` | Her HUD over other apps (ADR 0604), shown by the desk in a small window of its own: her ring, the words heard so far, the result with the number to say set apart, the choices, the follow-up window running out. No bridge: it moves its own window when dragged and sends the desk's `hud_*` commands; a double-click puts it back at the top |
| `ui/timeline.js` | Paused Web Animations positioned from an injected clock (ADR 0013); holding none and no cue, it asks for no frame and its time stands still (#134) |
| `ui/soul-text.css` | Shared styles for soul text and the orb: her words in the theme's roles (her gold is `chart-3`), her body over the brand art in the theme's `eris*` tokens, which the shell's Eris reads too |
| `ui/assets/` | Copies of `brand/eris/*.svg` (brand licence) |
| `tests/` | Timing rules (vitest), the asset copies, and `theme.test.ts`: every colour, font, size, radius and duration comes from the theme's `--desk-*` tokens |

Other apps reuse the soul text and the orb by importing them from this folder, for example the
onboarding app's import map maps `eris/` to `../../endue.eris/ui/`.

The manifest declares the shortcut that summons Eris from any app (ADR 0280), read by the app:
`endue.eris.shortcut` (`Alt+Enter`, ⌥↩ on macOS; `DESK_ERIS_SHORTCUT` overrides it), set in init.yaml.
The shortcut and the tray's Talk to Eris bring endue forward and open the talk line.
The core keeps her conversations (`brain.conversations.*`, ADR 0506); `endue.eris.conversations.keep-days`
(Settings › Apps) says for how many days (0, the default, keeps them until deleted); the app deletes older ones.

Attach open text file uses the saved file; unsaved edits are excluded. Its visible excerpt is sent
only with the next message, up to the bridge's 8,000-character message limit. Failed sends retain
the question. The frame keeps no history of its own: the core's store is the record (ADR 0575);
answers over 20,000 characters display a labelled excerpt in the history. No model tools execute.
Stop (or Escape in the field) stops the turn in the core with `brain.stop` and drops the rest of
what it streams; a tool call already sent runs on.

```bash
pnpm exec vitest run apps/eris
cargo run -p desk-cli -- app validate apps/eris
```
