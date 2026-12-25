# apps/notes

`endue.notes`, the desk's first file opener, on the public SDK only. Its `contributes.files` rule opens `*.md` and
`*.txt` (anywhere: the grants decide where it reads without asking) in an editor; `Mod+O` opens one. It answers the
desk's `desk.files.visit`, `.save` and `.revert` (`{ buffer, path }`) and `desk.buffers.show` (a listed note it lost
opens again) and `.closed`. Each note opens in a window of its own (ADR 0212). The first edit after a load or save
runs `desk.buffers.update { id, modified: true }`; `fs.watch` on each open file runs `desk.files.changed { path }`,
and `desk.files.on-change` decides.
Asleep out of sight (`ui.surface.state`, ADR 0070, ADR 0176), the SDK's `keepFiles` keeps its notes, watches,
caret, scroll and unsaved text (whole, or its change from the saved text); back, it neither asks nor takes the focus.
A dropped path becomes a link at the caret (ADR 0119; Markdown, relative to the note's folder, in a `.md` note), dropped text goes in as text, and with no note open dropped files open; reading a dropped path still needs a grant.
New note (`endue.notes.new`, `Mod+Alt+N`) writes a dated note in `~/Notes`. Eris can list, read, create, append to and replace library notes, and can show, rename or trash a library note or a note already open by its exact path. Edits preserve unsaved typing and writes keep a version.
The shelf beside the note lists `~/Notes` (newest first, a filter, New) and opens a note in its window; a note in
`~/Notes` saves quietly once typing pauses. Other notes keep their edits when switched and wait for Save.
`Mod+F` finds and replaces. A Markdown note shows its headings, emphasis, links and code as it is typed (ADR 0990);
its preview draws tables, tasks and the pictures on this computer, asking for those it may not read by name.
Open… and Save as… (`.open`, `.save-as`) use `dialog.*`, granted that file alone. The last 30 open notes go
to search; other `*.md`/`*.txt` under `~/Notes` are the palette's Notes group (`endue.notes.find`), read when changed.

A file outside its grants can ask for its folder to read or rename. An explicit Save can ask for the exact file. A
refusal is said on its status line and in the desk's notice: `Not allowed to read ~/Documents/x.md.` The palette's group never asks.

| Permission | Why |
| --- | --- |
| `fs:read` (`${home}/Notes/**`) | Read and watch notes; list `~/Notes` for new names and the palette |
| `fs:write` (`${home}/Notes/**`) | Save notes and make new ones |
| `cmd:invoke` (`desk.files.changed`, `.open`, `desk.buffers.update`, `.switch`, `.close`, `endue.notes.new`) | Say a file changed or is unsaved; open, close and make notes |

| File | Purpose |
| --- | --- |
| `ui/notes.js`, `ui/grants.js`, `ui/changes.js` | The desk's requests, fs calls with one ask on refusal, watches (a change that is Notes' own save is no news), the unsaved mark |
| `ui/library.js`, `ui/search.js` | `~/Notes` on disk: new names, the palette's Notes group; open notes in search |
| `ui/view.js`, `ui/editor.js` | The DOM: the name, path, unsaved mark and status; the text area that keeps the text, and stands in for the component |
| `ui/editor-view.js`, `ui/find-bar.js`, `ui/matches.js`, `ui/markdown-look.js` | The vendored component (`scripts/vendor-codemirror.mjs`), its find bar, the matches counted in slices, the look of Markdown |
| `ui/preview.js`, `ui/pictures.js` | The Markdown preview, and the files its pictures are |
| `ui/counter.js`, `ui/keep.js` | Word and character counts in a worker (`ui/count-worker.js`, #38); what notes keeps asleep, and reading that back |
| `ui/shelf.js`, `ui/shelf-view.js`, `ui/drops.js` | The shelf of `~/Notes`, auto-save, and the note's toolbar: Find, Preview and More, a menu with Rename and Delete (ADR 1009); drops: paths as links (or opened), text at the caret |

The text takes focus on show and visit; its name is the file name. Undo's and find's keys are its own; `Mod+S`, `Mod+O` and `Mod+W` reach the desk's keymap.
`pnpm exec vitest run apps/notes` · `cargo run -p desk-cli -- app validate apps/notes`
