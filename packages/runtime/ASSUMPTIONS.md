# Shell UI: assumptions

Decisions the brief left open, or where it disagreed with itself or with the repository. Each one is
cheap to change.

## Stack and placement

1. **No React.** The brief asks for React only when `packages/runtime` does not exist. It exists, and ADR
   0010 keeps the runtime free of a UI framework, so the shell is plain TypeScript and DOM with a small
   `h()` helper. The brief's `.tsx` names became `.ts` (`Desk.ts`, `Modes.ts`, ...).
2. **The shell lives in the runtime, not in `apps/`.** The design doc wants built-in features written
   as apps; the brief puts them in `packages/runtime/src/shell`. They can move into `apps/` once
   the app API covers chrome placement. The first-run Eris app (`apps/eris`) is unchanged.
3. **`pnpm dev`** (root or package) starts the shell on the browser stubs (`browserCore` for the core,
   kept in localStorage; `browserBridge` for the shell); `just dev` starts the desk app (the CEF shell
   since #97), which mounts the shell on the Rust core (#115). Since ADR 0040 the shell's windows hold the apps' centre and
   floating surfaces; unplaced ones take a slot of their own in the free area until moved, so no
   window moves or resizes for another. Windows can move, grow and fill over the whole app; every
   bar, the runtime's edge bars included, floats above them and clear of the others. Windows are
   normal by default, on the desktop's canvas, which Shift + drag pans; floating ones stay put above
   them (ADR 0082).
4. **Snapshots are render trees** (ADR 0011), not pixels. Boxes are recorded only for elements that CSS
   sizes, never for text-sized ones. The Eris canvas is captured as `data-mesh` (dot and link counts
   plus a hash of the rounded frame) and `data-rings` (displacement per ring, % of R), her voice
   cloud as `data-cloud` (how loud each sheet is, the person's voice negative; ADR 0570).
5. **Animations** are computed in JS from the injected clock (`Ticker`). CSS transitions are kept only
   for hover and theme changes, and the test fixture switches them off.

## Design values

6. **Light-theme status colours.** The brief's `status-attention-text` (#fa8aa1) is 2.3:1 on white, and
   the `warning` and `status-active` dots are under 3:1 there. Light uses `status-attention-text #b23a55`
   (5.8:1) and outlines status dots with the `input` colour (`--dot-outline`). Design should confirm.
7. **Eris colours** named in the mesh recipe (#f5e2b4, #d4a85f, #d9c79f, #a88a58, #2c2836, #8f87a8, white)
   became theme tokens (`erisGoldLight`, ... → `--desk-eris-*`), so no hex sits outside theme data.
8. **Dot and link sizes** were drawn for a sphere of R 102 (ADR 0570). At 128 px her R is 49: dots are
   scaled by √(49/102), not 49/102, and a link is at least 0.5 px, so each still reads.
9. **Halo** is a ring of her gold outside her limb: inside it her opaque body would hide it.
10. **Core glow** is drawn on her canvas over the opaque ground, out to 1.25R and never past the canvas.
11. **Shell dots** are thrown at random and kept only where none is nearer than 0.72 of an even spacing,
    so a shell has no clumps and no holes. The balanced body has 406 dots (250, 112, 44) and about 230
    links.
12. **Speaking pulse:** "45 ms per ring" and "reaches the rim after 220 ms" cannot both hold for 9 rings. The
    front reaches the rim at 220 ms (27.5 ms per ring) and each ring rises for 45 ms. Glyphs appear at the
    word time + 220 ms.
13. **User wave** per ring mixes its band with overall loudness so speech with little high end still
    reaches the inner rings.
14. **Interruption** is both voices active for 150 ms; Eris then scatters her line and drops later pulses.
15. **Soul text dissolve:** each glyph scatters over 1150 ms after its 0–450 ms delay (1.6 s in total).
    Rise, drift and rotation come from fixed formulas of glyph and line number.
16. **Progress bars** use `primary` but are 2 px lines, not fills; the one-lavender-fill check skips
    elements 2 px high or less. The new-profile dialog's Save button is the only primary fill.
17. **Recent drawer items** fade only their thumbnail, so the name keeps 4.5:1 until the item leaves at 24 h.

## Behaviour

18. **Desktop "+"** jumps to the first empty desktop (a profile has exactly four); it is disabled if none is empty.
19. **Profile menu:** "save to this profile" and "revert" are disabled while nothing changed. Saving bumps
    the minor version. A new profile stores all four desktops as they are.
20. **Profile switch** sends every open surface the next profile does not place on any desktop to the drawer.
21. **Layouts** are stored in the 1440×900 frame and mapped into the area between the bars; below that
    size surfaces move in and shrink (minimum 240×160). Eris's position is stored in window pixels and
    clamped to the screen.
22. **Resize** is from the bottom-right corner only. Pinned surfaces cannot be dragged.
23. **Typing anywhere** (a printable key with nothing focused) focuses the composer; Space does not. This is
    how the talk line opens now that ⌘K is the palette.
24. **Composer:** matching commands (the runtime's registry, apps' included) come first and
    "Tell Eris · ..." is always last; Enter runs the selected row. The fake brain answers with an echo
    and word timings proportional to letters.
25. **Agent click** opens that agent's screen as a surface in the middle; **space switch** selects the first
    agent of that space.
26. **Copy** ships in Korean (default) and English (`lang: "en"`).
27. **Tab order** follows the DOM. WebKit only tabs to buttons with Safari's "Tab highlights each item" on,
    so the e2e test checks the DOM focus order, not Tab presses.
28. **Test fonts:** the fixture uses a local system stack so runs stay offline; the dev page loads Inter
    from Google Fonts. SUIT is used only if installed.

## System layer, agent directory, windows and key bindings

29. **"Core layer" is named the system layer.** "Core" already means the Rust core (`desk-core`). It holds
    the profile switcher, the desktop switcher and the agent bar (ADR 0023). The desktop switcher went in
    too: it moves between a profile's slots and is not part of any one of them.
30. **Night hides the rail** (its `desk.shell.mode` in `apps/shell`), to show what a profile may change.
31. **The agent list comes from specs/brain/v0** (ADR 0024), mirroring endue AI's `AgentGetResponse`, A2A
    card and task, and `UserSpaceGetResponse` in camelCase. Working = a `working` A2A task targets the
    agent; waiting at the edge = `inactive`; archived agents are hidden. `personalColor` is not painted
    (tokens only). Only the first 100 agents and tasks are read.
32. **Running chips and the rail's task list** now come from A2A tasks too (goal, `insertedAt`, `progress`),
    newest first as the contract lists them. A task without `progress` shows no bar.
33. **More than six agents:** five show, the sixth place is "+N" and opens the rest in a popover.
34. **⌘N opens a surface on the desk** (a window inside the desk, not a second OS window). It starts with
    a launcher and cascades from the middle. ⌘T opens a new tab in an app's window: another window
    of that app, the only kind of tab a window takes (ADR 0270, ADR 0777). ⌘W closes the tab in use
    (the last one closes the surface) and ⇧⌘W the window with all its tabs; ⇧⌘] and ⇧⌘[ step through
    a window's tabs (⌃PageDown and ⌃PageUp elsewhere), ⌘1…⌘8 show one by its place and ⌘9 the last;
    ⌘] and ⌘[ (and ⌃Tab) move between the shell's views and app surfaces.
35. **Tabs are layout**, stored in the profile as `tabs` on a surface with the one shown (`tab`); a
    surface without `tabs` is one tab showing the view named by its id, and one saved with `panes`
    (a window split inside, before ADR 0270) reads its panes as tabs, so older layouts still load.
36. **Opening a view** fills the focused launcher tab if there is one, else focuses a tab already showing
    it, else opens its own surface.
37. **One key per command when rebinding.** A key taken from another command leaves that command unbound,
    and the shortcut list says where it came from. Only the person's changes are kept: the setting
    `desk.keys.bindings`, the last layer of the keymap, which desk.session saves. The list shows every
    command in the registry. In Chrome, ⌘N and ⌘W are kept by the browser, so on the dev page rebind
    them or use the palette; the desk app receives them.
38. **Korean copy** calls a window a 표면 (the product term) and a tab a 탭.

## On the policy runtime (ADR 0025)

39. **One desk.** `mountDesk` creates the runtime under the mode layer; app surfaces sit on its grid
    and its status line (desk.notify's echo area) is one line at the top centre. The shell's windows keep
    their own geometry; making them runtime surfaces is left for when the views become apps.
40. **Key clashes with desk.keys** (proposed in #70, for the maintainers to confirm): ⌘K stays the
    palette; Esc is `desk.keys.quit`, which also closes the shell's popovers and the talk line; ⌘W stays
    `desk.buffers.close` and closes the tab in use, since the shell's views are buffers; ⇧⌘D stays do
    not disturb and ⌘T is a new tab (⌘D until ADR 0777); cycling is
    `desk.display.focus-next`/`previous` with ⌘] and ⌘[ added.
    With Alt held, a letter key is named by the key, not by what macOS's Option composes.
41. **Modes are profiles.** The sample modes are desk.shell's contributed profiles; base became the
    default of `desk.shell.mode`. A profile's fields left out come from the base. The modes'
    `apps.json` named apps that do not exist (`endue.calendar`, `endue.notes`); profiles turn real
    apps on and off, so the samples only turn off `endue.dock`, `endue.toolbar` and `endue.sidebar`,
    whose places the rail, the bottom edge and the agent bar hold (#35). desk.profiles' own profiles
    (Default, Focus, Presenting) are listed after the shell's and lay out the base. The fixture and the
    dev page start in Morning (init.yaml's `profile:`).
42. **Unsaved desktops** are the session layer of `desk.shell.layouts`: revert drops it, saving moves it
    into the profile, switching profiles drops it. The shell's desktop, drawer, space, profile and
    unsaved desktops are kept by desk.session (part `shell`); Eris's mesh density and soul text are
    settings (`desk.shell.density`, `desk.shell.soul`), kept too when changed in the session.
43. **Colours** are desk.theme's tokens with `desk.shell.dark` and `desk.shell.light` on top; the values
    did not change. Light or dark is `desk.theme.scheme` (default dark), reduced motion
    `desk.theme.motion` (the fixture sets `full`, or `reduce` with `?reduced=1`).
44. **The palette** (`desk.palette`, M-x) is the one UI app the shell's pages install. `@endue-ai/ui`'s
    tokens (#72) use the same `--desk-*` names, so its elements fit the shell.
45. **Eris's body is opaque.** Her faces are translucent frost, so over a window the UI behind showed
    through and she was hard to see. `paint` lays the theme's `background` under the disc and every face
    first; the disc follows the rim in when the user's voice pulls it, so no band of ground shows outside
    her. On the desk's own background she looks as before.
46. **Talking to Eris** (`eris/talk.ts`): a click or Enter on her starts a spoken turn, a click while she
    listens answers at once, a click while she thinks or speaks starts over, Escape ends it. Listening
    ends after 1.1 s of quiet following speech, 8 s with nothing heard, or 15 s; thinking shows at least
    1.1 s. Until the core captures audio (`audio.capture.*` exists in the contract, `levels()` is still
    silent), the shell hears through the webview: after `perm.request("mic")`, `getUserMedia` into an
    AnalyserNode (fftSize 256, −90 to −25 dBFS) and the nine bands; words come from the platform's
    speech recognition when the page has one. She listens only once the person allows the microphone:
    while the question is open nothing says she listens (the floating window says she waits for an
    approval) and a second click asks nothing more; after a no she says she can be typed to and the
    turn ends (#161). Allowed but with no microphone to open, she listens to the recorded sample
    voice (`user-hello.json`). The rail's Listening button turns on only once the microphone is
    allowed, too. Recognised words go to `brain.say` like typed ones; otherwise she answers
    with a short sample line. She says the answer with the platform's speech synthesis, timed at
    140 ms (ko) or 62 ms (en) per character when it gives no timestamps, one pulse per syllable at
    0.75 strength so close pulses stay distinct at the rim. A signed macOS build needs the
    `com.apple.security.device.audio-input` entitlement under the hardened runtime.
47. **Her states glide** over 420 ms (`LookTween`): numbers move, switches (an alert's colour, the halo)
    flip halfway, and the same body is seen from one view to the next.
    While she listens and it is quiet, ripples run in from the rim after 0.8 s; while she thinks, a wave
    rolls from the core outwards (1.6 s), strongest in the inner rings. Sound always wins over both.
48. **Local agents sit first in the agent bar** (ADR 0110), under "Local": every program the core found
    (Claude Code, Codex) registers itself there, above the directory's agents, so they are there with no
    endue ID and offline. Their avatars carry two letters (CC, Cx) because both names start with a C;
    one lights while a run of it goes on. A click opens its screen as the view `local:<id>` in an
    820×600 window; the search field and the work request are built once, so a redraw never loses what
    the person types. A work request continues the session on screen, or starts one in a folder after
    New session; it is read-only until the person picks Allow edits, and Eris's `desk.agents.*` tools
    always run read-only. A tool waits four minutes for a run, then answers that it goes on.
49. **Her words are a card under her** (`eris/said.ts`, #161, #158): under her, or above her when there
    is more room there, inside the desk with 16 px to spare, at most 480 px wide. A line of up to 60
    characters is soul text, wrapped, and leaves with it; a longer one is kept as text (paragraphs,
    bullets, bold and code; never markup) until the person closes it or she says something else, and
    "Show what Eris said" (`desk.eris.said`) brings back her last 12 lines. The card is a `popover`, so
    the app's compositor draws it above every window (ADR 0166) and it takes its own presses.
