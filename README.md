<h1 align="center">
  <a href="https://endue.ai">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="brand/endue/endue-original-dark-color-lockup.svg">
      <img src="brand/endue/endue-original-light-color-lockup.svg" alt="endue" width="300">
    </picture>
  </a>
</h1>

<div align="center">

**UI Less is Ultimate UI.**

The open-source desktop where Eris, the secretary who lives there, runs the whole computer, makes
the apps you ask for and leads your agents, all on one canvas.

[Website](https://endue.ai) · [Download](#install) · [First five minutes](#your-first-five-minutes) ·
[Make an app](docs/apps/authoring.md) · [Roadmap](docs/roadmap.md)

[![Release](https://img.shields.io/github/v/release/endue-ai/endue?label=release)](https://github.com/endue-ai/endue/releases/latest)
[![License: Apache-2.0](https://img.shields.io/badge/license-Apache--2.0-blue)](LICENSE)
![Platform: macOS](https://img.shields.io/badge/platform-macOS-lightgrey)

<sub>English · [日本語](docs/i18n/ja/README.md) · [中文](docs/i18n/zh/README.md) ·
[Français](docs/i18n/fr/README.md) · [Deutsch](docs/i18n/de/README.md) · [한국어](docs/i18n/ko/README.md)</sub>

<a href="#install"><img src="docs/media/readme/hero.gif" alt="One typed line to Eris: she sets the volume to 30%, turns on Do Not Disturb, joins the 10:30 on Zoom and switches the desk to light mode, each step on her card, then says what she did" width="49%"></a> <img src="docs/media/readme/relay.gif" alt="One line to Eris hands three tasks to three agents at once: her threads of light run out to Claude Code and Codex, their answers run back into her, the baton of both waits with her for a moment, then rides out to Miso, who writes the release notes, and she sums it up" width="49%">

</div>

endue is a desktop app that is one OS. A terminal, a browser, Git, databases, documents and your agents
open as windows on one canvas, and Eris does what you ask across all of them and across the computer
itself: its settings, its other apps and their windows. Ask her for a tool and she makes it as an app.
Hand her a job and she splits it between Claude Code, Codex and your endue agents, and keeps them in
step. Every screen is an app you can restyle, rewrite or remove while it runs. The code is Apache-2.0,
there is no telemetry, and it works without an account.

> [!NOTE]
> endue is young and changes quickly. The macOS app, for Apple silicon, is signed, notarised and updates
> itself from 0.5.0. Windows and Linux desktop packages are not published yet; on Linux there is the
> command-line tool.

## What Eris does

Press `Enter` on the desk and type, or say "Hey Eris". She answers with the desk's own commands, shows
each step on a card beside her as she takes it, and says what she did. She runs on a model on this
computer, on an OpenAI-compatible server you name, on an agent program you already have, or on endue AI
when you sign in.

### She runs the whole computer

One sentence reaches everything the computer does, not only the desk:

- **Settings.** Volume, sound output and input, brightness, light or dark, Night Shift and True Tone,
  Do Not Disturb, Wi-Fi and Bluetooth, keyboard backlight, Low Power Mode, keep awake, lock and sleep.
- **Other apps.** She opens an app or a document, switches to it, does what its menus offer, moves,
  sizes and closes its windows, hides it or quits it. Your Mac's windows can sit on the canvas as live
  cards; a press brings the real one.
- **Your own tools.** She runs your Shortcuts by their names, reads Mail, Notes, Reminders, Calendar
  and Safari pages, and writes a note, a draft or an event once you approve the card.
- **The screen.** She looks, finds a control and points at it, and can click and type in a window
  behind yours without taking your pointer or keys. The moment you touch the mouse or keyboard, she
  waits.

What she does has a tier: she asks before anything that matters, one sentence or shortcut ("stop
everything") stops all of it, and Undo takes a whole request back as one step. On macOS, programs an
agent starts run confined to the folders and hosts they were granted.

<img src="docs/media/readme/mac.gif" alt="Four of the Mac's own windows, Safari, Mail, Calendar and Music, kept on the desk as live pictures and tidied side by side; one line to Eris and she reads Northwind's mail, puts the call on the Mac's Calendar, where it appears, and starts Focus Mix with a Shortcut" width="100%">

### She is there over every app

Behind another app, Eris keeps to a small island at the top of the screen. Folded in the menu bar, it says
what she is at. Under the pointer it opens to what she and your agents are doing. `Option+Enter` types to
her from any app, which stays in front; she answers there, and what she has to ask you, you allow or refuse
there too.

<img src="docs/media/readme/island.png" alt="Eris's island at the top of the screen in three moments: folded in the menu bar while she waits for Codex; open under the pointer, with what she and two agents are doing, a Type button and the microphone; and asking to allow one act" width="100%">

### Ask for an app, get an app

"Make me an app for my reading list" ends in an app, in seconds and on any brain, the smallest local
model too. She starts from a checklist, notes, a counter, a timer, a table or a chart, or writes the
page herself, opens it in a window, and puts it in the launcher; it keeps its data and is there after a
restart. Undo takes it away. A diagram or a page she only wants to show you is a sketch, kept for a
week unless you keep it. What she makes is an app like the built-in ones: open it, restyle it, or ask
her to change it.

<img src="docs/media/readme/make.gif" alt="Eris reads the Reading note, makes a Reading list app from the four books in it and opens it in a window beside the note, where two books get ticked off" width="100%">

### One desk for all your agents

Claude Code, Codex and your endue agents work beside her. Give Eris a job and she splits it into parts
that run at once, hands each to the agent whose session already holds the work, or the one best suited
to it, or the one with the most of its limit left, and says which reason she chose. Each agent floats
on the desk as its own face on a thread to her; work passes from one agent to the next as a baton, and
she holds it until you say yes when it needs you. The task panel counts what is done, and the
**work map** draws your own windows and each piece of Eris's work as islands: press one to go there.

<img src="docs/media/readme/agents.gif" alt="Claude Code's and Codex's own sessions open on the desk; one line to Eris splits the work: Claude Code fixes the flaky test, Codex updates the API docs and the endue agent Miso waits its turn to write the release notes; each floats on a thread to her while her task panel shows who works and who waits, until all three are done" width="100%">

### She remembers, and learns

She keeps her memory on this computer, and you can read and erase all of it. Show her a task once and
she keeps it as a skill; say a phrase for a run of steps and she learns it. With screen memory on, she
finds where you saw something. Each errand leaves a short replay to watch, kept a week, and live
subtitles in your language follow a call or a video. She opens the day with a briefing and closes it
with a wrap-up, and catches you up when you come back.

## The desk around her

### A canvas you pan, not screens you switch

The desk is one wide canvas. Windows stay where you put them and you move across them: scroll or hold
Shift and drag to pan, and the map in the corner shows where you are. Drag a window to an edge for half
the screen or to a corner for a quarter, spread everything out to pick one, keep separate desktops for
separate work, and pop any window out into an OS window of its own, then dock it back. The windows her
work opens gather in an island beside yours, so yours keep the keys.

<img src="docs/media/readme/canvas.gif" alt="The canvas pans to more windows and back while the map follows, a window dragged to the left edge takes half the screen, another dragged to a corner takes a quarter, and the windows spread out to pick one" width="100%">

### Shape every view and app until the UI disappears

Nothing on screen is fixed. Switch the theme and the design system, rebind keys, or put your own style
and script on any app's page, yourself or by telling Eris ("make the notes text bigger"). Views are
data, themes are values with no code, and a built-in feature is an app in the same folder format as
yours: replace it, or turn it off. Profiles save a set of apps, settings and a layout and switch in
one step.

### Already inside

A terminal, a browser, a file explorer, notes and Git Studio; viewers for spreadsheets, documents, slides,
PDFs, e-books, images, video, archives and structured data; a calendar, mail, and every chat service in one
interface; Ports, Traffic and Usage for what your agents and programs do. Docker Studio, API Studio, a
database client, Image Studio, a client for language models on this computer and more come from the market:
ask for what one does and the desk offers it. Each is an app in [`apps/`](apps/README.md). To write your
own, copy the smallest one from [`examples/`](examples/README.md) and run `just dev`: saving a file reloads
only that app.

## Your first five minutes

1. **Install endue** from the [latest release](https://github.com/endue-ai/endue/releases/latest) and
   open it ([Install](#install) has the details).
2. **Meet Eris.** The first run introduces her and asks for the microphone (**Not now** is fine) and an
   endue ID (**Skip for now** is fine: nothing needs an account).
3. **Open something.** Press `Mod+Alt+L` (`Mod` is `Cmd` on macOS), type `term` and press Enter. Do the
   same for `notes`. `Mod+K` searches apps, commands, documents and files in one list.
4. **Move around.** Scroll, or hold Shift and drag, to pan the canvas. Drag a window's title to the left
   edge to give it half the screen.
5. **Ask.** Press `Enter` on the desk and type a sentence: `turn the volume down`, `put Safari on the
   left half`, `make me an app for my groceries`. Type `tile` to lay the windows out.
6. **Make it yours.** Type `theme studio` in the talk line, then pick a theme with the arrows and Enter.

Everything you shape lives in `~/.desk`: `init.yaml`, your profiles, `keys.yaml`, your views and
`apps.lock`, plain files you can read, edit and keep in git. `endue export <folder|file.zip>` carries
them to another computer (`--with-data` adds the desk's own state, never secrets), `endue import` brings
them back without overwriting your `init.yaml`, and `endue doctor` lists every file with whether it reads
as its spec says.

## Install

| Platform | Get it |
| --- | --- |
| macOS, Apple silicon | The `darwin-aarch64` disk image from the [latest release](https://github.com/endue-ai/endue/releases/latest) |
| macOS, Intel | Not published: [build from source](#build-from-source) |
| Linux x86_64, command line | `curl -fsSL https://github.com/endue-ai/endue/releases/latest/download/install-cli.sh \| sh`, or the `endue-cli` archive from the [latest release](https://github.com/endue-ai/endue/releases/latest) |
| Windows, Linux desktop | Not published yet: [build from source](#build-from-source) |

On macOS, compare the SHA-256 of the disk image with `SHA256SUMS-macos` on the release page, open the
image and copy `endue.app` into Applications. The app then offers new versions itself.

The official command is `endue`. Try it from a source checkout with `cargo run -p desk-cli -- --help`.
Existing scripts can keep using `desk` throughout the current major release line.

<details>
<summary>Upgrading from Desk, or from 0.4.0 and earlier</summary>

endue is the graphical app formerly called Desk. 0.5.0 changes the app's identifier to
`ai.endue.desktop`, so it does not take over an earlier copy and starts with a new profile. To keep an
earlier profile, quit endue and copy `~/Library/Application Support/ai.endue.desk` to
`~/Library/Application Support/ai.endue.desktop` before the first launch.

- On macOS, quit Desk, mount the new `.dmg` and open `Install endue.command`. The installer updates an
  existing copy in Applications by its bundle ID, even if you renamed it. If you have several copies or
  another app named endue, open Terminal in the mounted image and run
  `"./Install endue.command" --to "/Applications/Studio.app"` with your chosen path. Select your existing
  Desk copy or an available filename.
- On Windows or Linux, use the same package type as your installed copy when that package is listed.
  Windows keeps the existing installation directory. Debian continues to track the package as
  `endue-desk`.
- Reopen the app. Your profiles and `apps.lock` stay in `~/.desk`. The app also keeps its existing
  settings, grants and credential references.

On the first launch with the app format, endue converts your saved app list, profiles and permissions.
Changed configuration files have a sibling backup ending in `.pre-app`.
Authors of community apps with executable code need to publish a build for the current SDK.

</details>

<details>
<summary>The command-line tool on Linux x86_64 servers</summary>

`install-cli.sh` from a release downloads that release's archive, checks it against `SHA256SUMS-cli`,
keeps it in `~/.local/share/endue/cli` and links `endue` into `~/.local/bin`; `--no-profile` leaves your
shell's startup file alone. To do the same by hand, download `endue-cli_<version>_linux-x86_64.tar.gz`
and `SHA256SUMS-cli` from the [latest release](https://github.com/endue-ai/endue/releases/latest) into an
empty directory. Run `sha256sum -c SHA256SUMS-cli`, then
`tar -xzf endue-cli_<version>_linux-x86_64.tar.gz`. Set `ENDUE_BRAIN_URL` to your brain v0 service and run
`./endue-cli_<version>_linux-x86_64/bin/endue run "hello"`.
[Verification for signed CLI releases](docs/releasing.md#verify-a-linux-cli-download)

</details>

## endue and endue.ai

[endue.ai](https://endue.ai) is the agent platform from the same team: agents that work for you in the
cloud. This app is the open-source desktop they come to. Sign in with an endue ID and your endue agents
and spaces appear on the desk beside the local ones.

Signing in is optional. Without an account Eris runs on a model on this computer or on an agent program
you already have, and everything in this repository works. endue AI and endue ID are closed services;
the app reaches them only through the public contracts in [`specs/`](specs).

**Privacy.** endue has no telemetry. A crash report is sent only after you allow it on the crash card, and it
names neither you nor your computer.

## Why endue

Picture a builder's garage: one room where the builder works in the middle, an assistant remembers and
asks, robot arms do the work, and every wall shows the work in the shape the builder wants. endue is that
garage, on your computer: a daily tool that is agent-native, draws your data in any view, and is yours to
reshape. Where it stands and where it goes is in [`docs/roadmap.md`](docs/roadmap.md).

## Build from source

```bash
pnpm install
just check && just test
just dev
```

You need Rust (the version is pinned in `rust-toolchain.toml`), Node 22+, pnpm, `just`, and cmake and
ninja for the app's Chromium (CEF), which its first build downloads; on Linux also the GTK 3, xdo,
AppIndicator and ALSA headers. The runtime tests run in headless Chromium of the app's own version,
which `just test-e2e` fetches once into `~/.cache/desk`. Run them with `just test-e2e`, never with
Playwright directly.

## Learn more

| I want to | Start here |
| --- | --- |
| Write an app, a view or a theme | [`docs/apps/authoring.md`](docs/apps/authoring.md), [`examples/`](examples/README.md) |
| See what is built in | [`apps/`](apps/README.md) |
| Understand how the layers fit | [`docs/architecture.md`](docs/architecture.md) |
| Know why a decision was made | [`docs/adr/`](docs/adr) |
| See where endue is going | [`docs/roadmap.md`](docs/roadmap.md) |
| Report a bug or suggest a change | [`CONTRIBUTING.md`](CONTRIBUTING.md), [`AGENTS.md`](AGENTS.md) (the map, for people and AI agents) |
| Report a vulnerability | [`SECURITY.md`](SECURITY.md) |

## License

Code is licensed under [Apache-2.0](LICENSE). The endue and Eris names, logos and illustrations in
`brand/` are not: see [brand/LICENSE](brand/LICENSE) and [TRADEMARK.md](TRADEMARK.md).
