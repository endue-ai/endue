# The words of endue.database

What the views show a person comes from one catalog by a named key (PG-108, NF-06, ADR 0366).

- The catalog: a folder per language, `ui/strings/<language>/`, in parts by area (`main.json`,
  `results.json`, `drivers.json` …), in the desk's message format (ADR 0250,
  `specs/app/v0/messages.schema.json`): an id is camelCase words joined by dots, its first word the view or
  `features.<feature>` (`grid.noRows`, `plan.columnShare`); a message is a text with `{name}` placeholders, or
  plural forms (`one`, `other`, and the rest of `Intl.PluralRules`' categories) that the `count` parameter
  picks. English, Korean, Japanese, Chinese, French and German are complete, and `scripts/catalog-lint.mjs`
  keeps them so. `ui/strings/agents.json` is what agents and models read, in English only.
- The titles of the window and the commands: `ui/strings/manifest/<language>.json`, the manifest's `messages`
  folder. The desk reads it for a `titleMessage` without reading the app's own words.
- The lookup: `ui/strings/index.js`. `t(key, params)` fills a message; a number parameter, the count among
  them, is written in the language's way (`Intl.NumberFormat`), so pass a string for a number that is not a
  quantity (an SRID, an ordinal). `nodes(key, params)` gives the message as text and nodes, for a message
  that holds one. `number(n)` writes any quantity, and `formatCount` (`ui/format.js`) goes through it.
  `clock(at)` and `day(at)` write a moment by the catalog's `format.time` and `format.date` patterns, with the
  language's digits, on the 24-hour clock.
- A message is a whole sentence. No piece of one is put into another: a count is a plural message, a choice
  is a message per case, names are joined by `listed`. A module never calls `t` as it loads, when the language
  is not known yet: a table keeps keys. Nothing decides by comparing a message's words.
- The language: the desk hands it to the app (`ctx.messages`, ADR 0250). `ui/main.js` reads the parts of its
  folder, all at once, before the page mounts and again on each change; English comes with the module and
  asks for no file. A part that does not come, and a key a language lacks, read in English.
- A change while the app is open (`followLanguage`, `ui/strings/markup.js`): the explorer and the buffer on
  screen are drawn again, then every text `t` gave out is said again where it stands (`again`), so the editor's
  text, a result and a half-filled form stay. Cells, rows of the tree, code and `translate="no"` are data and
  are never touched. A worker is handed the language's words (`ui/strings/workers.js`).
- Agents: what a command answers is English on every desk, by `english(key)` or `inEnglish(text)`.
- Adding a language: its folder next to `en/`, its file in `manifest/`, and the desk's own list (ADR 0458).
- The server's words: an error, a notice or a message from the server is shown as it came, never looked
  up. `serverWords(doc, text)` marks it (`data-words="server"`, `translate="no"`) inside the catalog's
  sentence around it (`copyImport.server`: "The server: {error}").
- A result's values are data: the grid, the value viewer and the exports show them as the server sent them,
  in every language (NF-10). Only the app's own interface is formatted.

## The lint

`scripts/strings-lint.mjs` runs in `just check` (its tests in `node --test scripts/*.test.mjs`). It reads
every view module of the app: a `.js` file under `ui/`, outside `vendor/`, named `view.js`, `view-*.js`
or `*-view.js`. A string or template literal there fails when it reads as words: a word with a capital
(`Run`), two words or more (`no rows`), a template with a placeholder and a word (`${n} rows`), or
anything with a letter put straight into what the page shows (`textContent`, `title`, `placeholder`,
`alt`, `label`, `aria-label`). Import specifiers, object keys, comparisons, `case` labels, `class`,
`style` and `value` values, selectors and KeyboardEvent key names never count. There is no baseline: the
view modules hold no literal a person reads.

Not caught: a lone lowercase word outside those places (`"read-only"` in an array), which the catalog's
tests (`tests/strings.test.ts`) do not see either. Review keeps them out.

## Still English

Key names, SQL, plan nodes, the catalog's own words (`INVALID`, `SHARE UPDATE EXCLUSIVE`), units, the names of
workers, and the manifest's `name`, `description` and setting descriptions, which have no message key.
