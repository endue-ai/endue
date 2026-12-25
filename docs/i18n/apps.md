# An app in the desk's languages

The desk speaks English, Korean, Japanese, Simplified Chinese, French and German (ADR 0458). An app that
ships catalogs follows the person's choice.

## Files

```
apps/my-app/
  app.json            "messages": "messages"
  messages/en.json    required, the source
  messages/ko.json    and ja, zh, fr, de
```

A catalog maps an id to a text, or to the plural forms the `count` parameter picks
(`specs/app/v0/messages.schema.json`):

```json
{
  "title": "Ports",
  "list.empty": "Nothing listens on {host}",
  "list.count": { "one": "{count} port", "other": "{count} ports" }
}
```

Plural forms: `one` and `other` in English and German; `one`, `many` and `other` in French; a plain text
(or `other`) in Korean, Japanese and Chinese.

## Wiring

* **The page**: `ctx.messages.t("list.count", { count })`. Draw again on `ctx.messages.onChange`, and pass
  `ctx.messages.language()` to `Intl.NumberFormat` and `Intl.DateTimeFormat`. Write a whole sentence as one
  message; never join two.
* **The window and its commands**: in `app.json`, `"titleMessage": "title"` beside `"title": "Ports"`. The desk
  reads the catalog itself, and again when the language changes. An English desk shows `title`, so it says
  what `en.json` does. An app with a catalog has one for its every window and command.
* **A language of your own list**: look a value up in a table. `scripts/copy-lint.mjs` refuses `lang === "ko"`.

### Text in other places

* **Static HTML**: give the element `data-t="list.refresh"` and no text, and fill every one at the start and on
  `onChange` (`label()` in `apps/ports/ui/page.js`, with `data-label` for an `aria-label`).
* **Tables a module builds as it loads**: `t` has no catalog yet. Keep ids (`{ open: "state.open" }`) or
  functions (`() => t("state.open")`), and call `t` where the text is drawn.
* **Errors in modules and workers**: throw a code and its values (`{ code: "tooLarge", size }`), and word them
  where they are shown, `t("error.tooLarge", { size })`. A worker has no `ctx`: send it ids, never texts. What an
  agent's command answers stays English.
* **Model prompts**: tool names, schemas and instructions stay English. To have the answer in the person's
  language, name it in the prompt: `ctx.messages.language()`.
* **Dev pages**: `dev/sdk.js` gives its own `ctx`. Add `messages` over the app's catalogs and `?lang=`
  (`apps/network/dev/sdk.js`); api-studio, docker-studio and git-studio have none yet.
* **Manifests**: only surfaces and commands have a `titleMessage`. Leave the rest of the text in English: the app's
  `name` and `description`, commands' `description`, settings' `description`, the `title` of palette providers,
  profiles' `name` and `description`, themes' `name`, and what `view`, `connector`, `pack` and `design-system`
  blocks say.

## Tests

Read the words from the catalog, so a new wording breaks no test:

```ts
const words = JSON.parse(readFileSync(join(app, "messages/en.json"), "utf8"));
expect(button.textContent).toBe(words["list.refresh"]);
```

`node scripts/catalog-lint.mjs` (in `just check`) compares every language with English: the ids, the
`{parameters}`, the plural forms. A folder that lacks one of the six fails, and so does a window or a command
of an app with a catalog that has no `titleMessage`. Look at the app in German, whose words are the longest,
at 360 px.

When main moves under a translation branch, read `git diff HEAD...origin/main -- '*messages/en.json'`, merge,
and translate again what it shows: the lint names the ids main added, but not the English it reworded.

## What stays as it is

Use the words of [the glossary](glossary.md), which also lists the names nobody translates. Leave alone
command and setting ids, file names, key names, code, units, what the person wrote and what a server or
program said. An agent reads a command's `description`, so it stays English; `keywords` may hold any language.
