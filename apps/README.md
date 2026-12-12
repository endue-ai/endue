# apps

endue's built-in features, written as apps in exactly the same folder format as community apps. If
there were two formats, the API would have holes.

| App | Role |
| --- | --- |
| `eris/` | The secretary (assets are under the `brand/` licence) |
| `sidebar/` | Left bar: agents and spaces |
| `toolbar/` | Right status panel: the drawer list (apps, access) |
| `terminal/` | The person's shell in a PTY the core runs: several as tabs and desk buffers (`endue.terminal`, ADR 0037) |
| `onboarding/` | First-run scenario |
| `explorer/` | The folders the person allows as a tree (`endue.explorer`); files open through `desk.files` |
| `astronomy/` | Interactive solar system, satellite catalog, world calendars, time scales and the 24 solar terms (`endue.astronomy`) |
| `calendar/` | iCalendar (RFC 5545) files in month, week, day and agenda views (`endue.calendar`), with reminders and commands for agents |
| `launcher/` | Launcher (`endue.launcher`, ADR 0217): a grid of every app that opens on the desk, over the whole app, the ones opened lately first, filtered as you type; shown by the account bar's first button, `Mod+Alt+L` or the palette. The desk has no dock |
| `mail/` | The person's mail from the index as threads in mailboxes, invitations read and answered (iTIP, iMIP), changes through the connector's commands (`endue.mail`) |
| `chat/` | Every chat service in one interface (`endue.chat`): Slack, Discord, Teams and any chat connector's messages by service and workspace, threads, reactions, replies, edits; four layouts (Conversation, Inbox, Timeline, Columns), changes through each connector's `chat.*` commands |
| `chat-digest/` | Chats at a glance (`endue.chat-digest`): a data-only `view` app, a page of universal views: unread counts, mentions, direct messages and the latest across every service |
| `projects/` | Project management over every task source (`endue.projects`): Jira, Linear, Asana and GitHub work read through adapters (ADR 0085) into Kanban, Swimlane, List, Database, Timeline and Calendar views; moves, dates, priority and assignee through the connectors' `task.move` and `task.update` |
| `views/` | The view engine (`desk.views`): opens any view by id, draws the deprecated item views (`specs/view/v0`) as surfaces over the core's `data.*` and `view.*`, and hands universal ones to `desk.universal` (ADR 0103) |
| `universal/` | Universal View (`desk.universal`): opens a universal view (`specs/view/v0/universal.schema.json`) of inline data, a file, a URL, another app's command or the index, as a timeline, calendar, board, list, text, chat, agent run, chart, stat or detail, or a page of them (ADR 0087, ADR 0103) |
| `fleet/` | The control center for agents (`desk.fleet`, ADR 0100, ADR 0542): Needs you first (what waits for your approval or answer, what failed or finished unseen, what went quiet), each with why and its action and worked from the keyboard, then every run as a board, a list and a timeline; its count on the agent bar |
| `login/` | The start at login (`desk.login`, ADR 0225): a data-only `policy` app; `desk.login.start` has the shell register the desk as a login item that starts it with no window |
| `today/` | The day at a glance (`desk.today`): a data-only `view` app, a page of universal views that `desk.universal` draws; `Mod+T` opens it |
| `github/` | Your GitHub work as tasks (`desk.github`): an http connector the core runs (ADR 0106), the issues assigned to you, the reviews you owe and your own pull requests; the token stays in the core |
| `pack-github/` | The GitHub pack (`desk.pack-github`, ADR 0108): data only, it brings `desk.github`, opens a board and a timeline of your GitHub work and switches to "Builder morning"; "Set up GitHub" to Eris applies it, Undo takes it back |
| `item/` | One item in Desk (`desk.item`): the data-only `view` app, a universal detail view, that the palette's Open in Desk shows |
| `inspector/` | What the desk holds now, read-only (`desk.inspector`, autoload): the render tree, surfaces and buffers, the last commands, grants, settings by layer, apps, bridge calls; `desk inspect` prints its Export JSON |
| `memory/` | What Eris knows, kept on this computer (`endue.memory`, autoload): facts and conversations, search, edit a fact, forget one or everything (ADR 0095) |
| `routines/` | What Eris does by herself (`endue.routines`, ADR 0500): routines that run at set times while the desk runs, the calls they held for the person with Approve and Deny, and the recent runs, through `desk.routines.*` |
| `agents/` | Every agent as a card (`endue.agents`, autoload, ADR 0112): your endue AI agents (`studio.*`) and the agent programs the core finds on this computer (`agents.*`) in one Home (cards with source and status chips and search, and the Activity board: Waiting, Active, Failed, Done), one Studio (the card's facets with an inspector beside it, Delete with the name typed) and New agent (find in the catalog, or build from scratch); a chat with a local agent whose reply streams, Stop, and its sessions' history |
| `computer/` | Eris uses your computer (`endue.computer`, autoload, ADR 0123): her tools to look, find, click, type, press keys and open and switch apps through `computer.*`, each act approved by the person and kept as a run with a screenshot; the Computer page with what macOS allows (Accessibility, Screen Recording), the apps she may operate, Stop and Resume; the banner the desk shows above every app while she acts |
| `android-emulator/` | Android Emulator (`endue.android-emulator`) brings a local Android virtual device into Desk with touch and keyboard input, reusable test conditions, APK installation, logcat and snapshots |
| `screens/` | Screen Sharing (`endue.screens`, autoload, ADR 0133): another Mac's screen in a desk window over VNC, the protocol macOS Screen Sharing speaks; the kept computers, the macOS or VNC sign-in asked each time and never kept, View only and Fit; noVNC (vendored, MPL-2.0) over the core's `net.connect`, granted per computer |
| `system/` | The computer itself (`endue.system`, autoload, ADR 0470): volume, mute, light or dark mode and power on one page, and the same controls as agent commands; lock, sleep and display sleep run when the person's line asked for them, restart, shut down and log out wait for approval every time, and an agent's change is told on a notice with Undo |
| `shortcuts/` | The person's macOS Shortcuts for Eris (`endue.shortcuts`, autoload, ADR 0640): which shortcuts Eris and agents may run, each asking first or running at once, and the words that run one from the voice and the talk line; HomeKit scenes are reached through them; off macOS it points to a local MCP server |

The desk's default policies (ADR 0017), each a `desk.*` app. All but the palette are `policy` apps:
no code, only what they contribute in `app.json`. Turn one off and another app can take its place.

| App | Like (Emacs) | Decides |
| --- | --- | --- |
| `display/` (`desk.display`) | `window.el`, `display-buffer-alist` | Where a new surface goes, how big, whether it takes the focus |
| `palette/` (`desk.palette`) | `M-x`, the minibuffer | The command palette, picking one of many, run history, cancel (a UI app) |
| `browser/` | Browser (`endue.browser`, autoload, ADR 0216): surf the web in a desk window. A toolbar (back, forward, reload or stop, an address field that takes an address or words to search for) over a live page, which is a web view of the desk's (`web.*` under `web:browse`): a browser of its own with nothing of the desk in it, drawn over the app's surface. The address comes back after a sleep. The desk's assistant reads the page and acts in it (`web.read`, `web.act` under `web:control`, ADR 0272): agent commands `.read`, `.scroll`, `.click`, `.type`, `.key`, `.select`, `.back`, `.forward` beside `.go` and `.reload`, each answering the page as it reads afterwards; the four that act in the page wait for approval when an agent calls them. Commands `endue.browser.open`, `.stop`; settings `endue.browser.home`, `.search` |
| `buffers/` (`desk.buffers`) | `buffer.el`, `ibuffer` | The buffer list, switching, asking before closing unsaved work, what shows next |
| `files/` (`desk.files`) | `files.el`, `auto-mode-alist` | Which app opens a file, recent files, saving, changes on disk |
| `session/` (`desk.session`) | `desktop.el`, `savehist` | Putting the layout, open files, focus and history back at start |
| `market/` (`desk.market`) | `package.el`'s archives | Which market indexes Settings, Market lists beside the theme markets (`desk.market.indexes`, ADR 0107) |
| `notify/` (`desk.notify`) | the echo area, `*Messages*` | How long notifications stay by level, do not disturb, history |
| `theme/` (`desk.theme`) | `load-theme`, `defface` | Light or dark, following the OS, high contrast, reduced motion |
| `design/` (`desk.design`) | `defface` per widget | Which design system the components are made of (`desk.design.active`, ADR 0090) |
| `customize/` (`desk.customize`) | Emacs's `custom.el` | The person's own style and script on any app's page, per endue account (ADR 0398) |
| `profiles/` (`desk.profiles`) | `init.el` | Profiles: an app set plus settings, switched and saved (formerly `modes/`) |
| `shell/` (`desk.shell`) | a frame's parameters | What a profile lays out in the shell (desktops 1–4), Eris's mesh and soul, the shell's colours, the sample profiles |

The base apps a person works with from the first day (requirements, BASE):

| App | Role |
| --- | --- |
| `notes/` (`endue.notes`) | Markdown and text files in a plain text area: the first file opener |
| `git/` (`endue.git`) | A keyboard-first front for Git: status, staging, commits, the log as a graph, diffs; every operation a command |
| `git-studio/` (`endue.git-studio`) | A graphical Git client: the commit graph with the work in progress on top, branches, tags, stashes and worktrees, staging, diffs, history operations from the graph, a conflict tool, blame, and AI for messages and explanations |
| `database/` (`endue.database`) | A client for PostgreSQL, MySQL / MariaDB and SQLite through their own command-line clients (ADR 0038): connections, an explorer, SQL consoles, exact results, guards for read-only and production connections |
| `api-studio/` (`endue.api-studio`) | An HTTP client: requests with params, bodies, headers and auth; collections as folders of plain files in Git; environments with secrets kept off disk; scripts, checks and tests; a runner with data rows; OpenAPI, HAR and curl import; code in a dozen languages; and an assistant that explains failures and writes tests |
| `docker/` (`endue.docker`) | Containers, Compose projects, images, volumes and networks: logs that follow, a container's detail, a shell, clean-up; every operation a command |
| `docker-studio/` (`endue.docker-studio`) | A graphical Docker client: a live dashboard, containers by Compose stack with logs, files, stats and a shell, images with layers and a run form, volumes, networks, stacks with their service map, builds, and AI that diagnoses failures |
| `ports/` (`endue.ports`) | Every TCP port this computer listens on and who holds it: a radar (a sector a project, age outward, memory as size) or a list, how far each reaches, what was left behind; looks only while it shows; `list`, `who` and `free` for agents, nothing that ends a process (autoload, ADR 0448) |
| `traffic/` (`endue.traffic`) | Where this computer's programs connect to, whose each is, and how much goes each way: this computer and your network as two counts, the addresses outside as a list, and a journal of the last day; looks only while it shows and blocks nothing; `connections` and `destinations` for agents, read-only (autoload, ADR 0449) |
| `usage/` (`endue.usage`) | What the local agent programs used, account by account, and how much of each limit is left: a ring per window with its countdown, burn rate and forecast, the history by program, model or project, and a strip floated above the windows; reads what the desk counts and keeps nothing; `left` and `summary` for agents, read-only (autoload, ADR 0537) |
| `network/` (`endue.network`) | Who is on the network this computer is on, how safe it is and why it is slow: a map around the router, a checkup scored out of 100 with what to do, the Wi-Fi channels' congestion, a log of devices that come and go; macOS's own programs only, the private network only (autoload, ADR 0266) |

The agent programs a person already has, attached as an app (AG-09) and off until the person turns
it on (`autoload`: Claude and Codex are not on by default, ADR 0084):

| App | Role |
| --- | --- |
| `local-agents/` (`endue.local-agents`) | Claude Code, Codex, Gemini CLI, Grok CLI, Qwen Code, Copilot CLI, Cursor Agent and OpenCode, found by their versions and asked through their non-interactive modes, read-only by default: the agents found, a chat with one, answers compared side by side, a kanban board of tasks they work through, the activity; every operation a command. The card Home of `agents/` shows the agents the core finds beside the endue ones (ADR 0112); this app stays for its compare, board and tools |
| `local-models/` (`endue.local-models`) | A client for the language models that run on this computer: the Ollama, llama.cpp and OpenAI-compatible servers found or added, their models with what each can do, and chat in threads kept as files, streamed as markdown with reasoning, speed and every version of an answer (ADR 0267) |

The knowledge base over those programs' own sessions (ADR 0403, ADR 0404), off until the person opens it
and presses Read agent sessions:

| App | Role |
| --- | --- |
| `knowledge/` (`endue.knowledge`) | The sessions Claude Code and Codex keep on this computer (the folders the core's local agents read, ADR 0110), read by the built-in connector `desk.agent-sessions`, as a graph of the files, tickets, pull requests, ADRs and branches they share (weighed by relation and rarity, hubs as filters), what lies around a node, notes in `~/.desk/knowledge` linked as `[[name]]`, and the agent tools `endue.knowledge.search`, `related` and `note` |

The file apps: one app per thing a person does with a file, every format of that kind in one
interface (ADR 0045). Each reads; none edits yet. Each autoloads: off at start, on when a file it
claims opens, off when its last buffer closes (ADR 0046). A file an app cannot draw opens as its
details (name, size, format, why).

| App | Role |
| --- | --- |
| `sheets/` (`endue.sheets`) | Every spreadsheet in one grid with sheet tabs and a formula bar: Excel (xlsx, xls, xlsb), Numbers, OpenDocument, CSV and TSV (delimiter and encoding detected), DIF, SYLK, Lotus, Quattro, Google Sheets shortcuts; edits CSV and TSV cells losslessly, the rest read-only (ADR 0071); SheetJS vendored (ADR 0043); large workbooks read in ranges and parsed in a worker with progress |
| `docs/` (`endue.docs`) | Every word-processor document as pages with an outline and comments: Word (docx and, with its formatting, doc), OpenDocument, RTF, HWPX and HWP 5.0 with their formatting, AbiWord, WordPerfect and Works text, Pages previews, Google Docs shortcuts; one document model, its own readers; large files in a worker with progress, links through `shell.open` |
| `slides/` (`endue.slides`) | Every presentation with a thumbnail rail, speaker notes and play mode: PowerPoint (pptx, and ppt drawn from the binary format), OpenDocument, Keynote previews, Google Slides shortcuts; layouts, masters and themes resolved; large decks in a worker with progress, links and slide jumps |
| `reader/` (`endue.reader`) | PDFs, e-books and comics with contents, search, bookmarks and notes: PDF (pdf.js vendored, ADR 0042) read by range in a pdf.js worker, XPS, EPUB, MOBI and KF8, FB2, DjVu, CBZ, CBT, CB7 and CBR (DjVu, 7z and RAR through `endue.formats`); progress, links through `shell.open` |
| `images/` (`endue.images`) | Every still image in one viewer with zoom, EXIF, the folder and compare: the web formats Chromium decodes (JPEG XL among them), its own uncompressed-RGB TIFF, TGA, Netpbm, QOI, DDS, HDR, EXR, ICNS, KTX, DICOM, FITS and NIfTI decoders, RAW previews; large files decoded in a worker with progress. HEIC and other TIFFs do not show in this build: they open as details with Show in Finder (ADR 0174) |
| `player/` (`endue.player`) | Video and audio files in one player with subtitles and playlists, streamed through `fs.url` (ADR 0041): what Chromium plays natively, Matroska, AVI, FLV, Ogg, MXF and MPEG-TS remuxed to MSE, the rest (AAC, WMV, Xvid, Theora, RealMedia, WMA, APE, ...) decoded by FFmpeg in WebAssembly (LGPL 2.1, ADR 0050); MIDI and AU played by the app. H.264 and HEVC video do not play in this build: they open as details with Show in Finder (ADR 0174) |
| `data/` (`endue.data`) | Structured data and configuration as a tree and raw text with search, JSON Schema validation and masked secrets: JSON family, YAML, TOML, XML, property lists, INI, properties, dotenv, HCL, MessagePack, CBOR, BSON; large files read in ranges and parsed in a worker with progress |
| `archives/` (`endue.archives`) | Every archive, package and disk image as a tree with previews and safe extraction: ZIP family, tar with gzip, bzip2, xz, zstd and LZ4, 7z, RAR 4 and 5, ISO, deb, rpm, gem, pkg, cab, and the files inside raw, VHD, VHDX, VMDK and QCOW2 disks (FAT, exFAT, ext, NTFS), DMGs (HFS+, APFS), Snaps, AppImages and WIMs, through `endue.formats`; ranged reads (ADR 0041), progress with Cancel; MSI, ARJ and LHA listed |
| `web/` (`endue.web`) | Saved pages drawn safely in a shadow root after an allowlist sanitizer (ADR 0044), MHTML, web archives, WARC and MAFF, link files (url, webloc, desktop, lnk) as cards, RSS, Atom and OPML; no script runs and nothing is fetched; external links open through `shell.open` (ADR 0047), large pages parsed in slices with progress |

The file apps read large files in ranges and work off the main thread with the SDK's `readBytes`,
`byteSource` and `startWorker`, and show `<desk-progress>` from `@endue-ai/ui` with Cancel (ADR 0048).
Decoders that several apps need live once, in a library app (kind `library`, ADR 0049): it runs
nothing itself, is never turned off, and its modules run in the importing app's frame under that
app's grants. Apps import it as `@endue-ai/formats/<folder>/<file>.js` through an import map entry
`"@endue-ai/formats/": "/endue.formats/lib/"`; workers, which import maps do not reach, import it by URL.
`endue.owners` (ADR 0412) is a library too; it parses what the system's own programs answer.

| App | Role |
| --- | --- |
| `formats/` (`endue.formats`) | Shared readers over a ranged `Source`, answering one `Archive` shape: `codecs` (deflate glue, bzip2, LZMA/xz, Zstandard, LZ4, LZW), `sevenzip`, `rar` (RAR 4 and 5, ADR 0051), `djvu` (pages, text, outline), `disk` (VHD, VHDX, VMDK, QCOW2, MBR, GPT, FAT, exFAT, ext, NTFS), `apple` (UDIF, HFS+, APFS, LZFSE), `packs` (SquashFS, AppImage, WIM); imported by `endue.archives` and `endue.reader` |
| `owners/` (`endue.owners`) | Who owns each process on macOS and Linux: readers for the process table, folders, TCP listeners and git's work trees, command lines with their secrets masked, and one join that names the owner (run, agent, terminal, container, app, shell, system) and whether anything still holds the process; for Ports, Traffic and the Fleet board |

The built-in themes: apps of kind `theme` (ADR 0056, ADR 0057), values and the font and image files
they name, no code. Installing one does not apply it: `desk.theme.active` names the one in force, set
from the theme studio, `desk.theme.use` or `desk theme apply`. `examples/app-hello-theme` is the
smallest; `docs/apps/authoring.md` (Making a theme) says how to make one.

| App | Role |
| --- | --- |
| `theme-paper/` (`endue.theme-paper`) | Paper & Ink: warm paper and ink-blue accents, Literata, a paper grain behind the windows, soft corners, calm motion |
| `theme-amber/` (`endue.theme-amber`) | Amber CRT: an amber phosphor terminal, IBM Plex Mono everywhere, scanlines, square corners, snappy motion |
| `theme-glass/` (`endue.theme-glass`) | Glass: translucent panes that blur an aurora behind them, round corners, deep shadows |
| `theme-fjord/` (`endue.theme-fjord`) | Fjord: cool northern blues, a gradient of deep water or mist, subtle corners, roomy controls |

The built-in design systems: apps of kind `design-system` (ADR 0090), named choices per component over
any theme, no code. `desk.design.active` names the one in force, set from the design system studio or
`desk.design.use`.

| App | Role |
| --- | --- |
| `design-blueprint/` (`endue.design-blueprint`) | Blueprint: square corners, semibold caps on buttons, outlined actions, underlined fields and tabs, a brand bar on the active row |
| `design-soft/` (`endue.design-soft`) | Soft: pill buttons with a soft tint, filled fields, pill tabs, raised cards, solid badges |
| `design-compact/` (`endue.design-compact`) | Compact: small controls, tight padding, ghost buttons, dense rows and tables, thin rings |

Every app folder holds `app.json`, `README.md`, and as needed `ui/`, `logic/`, `tool/` and `tests/`
(a theme: `fonts/`, `images/` and `tests/`).

Status: `sidebar`, `eris`, `onboarding`, `toolbar`, `dock`, `terminal` and the ten `desk.*` policies work. With the
shell (`mountDesk`, ADR 0025), the agent bar, the rail and the bottom edge hold the places of `sidebar`,
`toolbar` and `dock`, and the shell's profiles turn those three off. The runtime puts `left`, `right` and
`bottom` surfaces on the desk's edges, as `desk.display` says. The first run still draws its own frame of
the toolbar, dock, profiles and left bar inside its overlay. The view engine `desk.views` draws six of the
ten view components over the core's item index; `calendar`, `kanban`, `chart` and `detail` come later.
`just dev` installs every folder here that has a `app.json` as a built-in app.

Settings, default keys and personal preference storage belong to the runtime core (ADR 0055),
not an app. Apps can contribute additional bindings with `contributes.keys`.

## Types in an app's scripts

An app's scripts are plain JavaScript with no build step. `just check` also type-checks those of the
apps that `tsconfig.apps.json` names, and every example's: a call of a bridge method that does not
exist, or with the wrong params, fails there (#934). The list only grows. To add an app:

1. Add `apps/<name>` to `include` in `tsconfig.apps.json`, and `<name>` to `scripts/checked-apps.json`.
2. Run `pnpm exec tsc -p tsconfig.apps.json` and write the types it asks for as JSDoc, with no change to
   what runs.
3. Give a type to whatever bridge calls are made on. A parameter with no type is `any`, and a call made
   on `any` is never checked. `mount` in `defineUiApp` knows its context; a module it hands it to does
   not.

The types are the packages' own: `@endue-ai/app-sdk` for the context, `@endue-ai/bridge` for what the
bridge answers, `@endue-ai/ui` for the kit's elements.

```js
/** @param {Pick<import("@endue-ai/app-sdk").AppContext, "bridge" | "state">} ctx */
export async function createList({ bridge, state }) {
  // The page has this element, so it is not null.
  const list = /** @type {HTMLElement} */ (document.getElementById("list"));
  // What the app kept is `unknown` until the app says what it kept.
  const open = /** @type {{ open?: string } | undefined} */ (state.get())?.open;
  // `const` keeps the permission's name: a plain string is not one.
  const scope = /** @type {const} */ ({ permission: "app:manage" });
  const { apps } = await bridge.call("app.list", { scope });
  list.textContent = apps.map((app) => (app.id === open ? `${app.id} (open)` : app.id)).join(", ");
}
```
