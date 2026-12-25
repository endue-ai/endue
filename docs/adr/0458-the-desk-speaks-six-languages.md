---
status: accepted
date: 2026-12-09
decision-makers: Team endue
---

# The desk speaks six languages

Amends ADR 0250 (the languages, and who has to have them), ADR 0276 (the shell's), ADR 0393 (titles
follow a change) and ADR 0446 (the voice where the desk reads another language).

## Context and Problem Statement

The desk's words come from catalogs (ADR 0250), in English and Korean. Japanese, Chinese, French and
German readers have our documents in their language and an English desk. Which languages does the
desk speak, what must be translated, and what does Eris do in a language she cannot speak?

## Decision Drivers

* A desk half in English is worse than an English one, so a language is whole or fails the check.
* Speech is a model and recordings per language; words are a file.
* A choice of language applies at once, as it does today.

## Considered Options

1. Four more languages for the words, and the two she has for Eris's voice.
2. Four more languages once she speaks them all.
3. Catalogs loaded one language at a time, by request.

## Decision Outcome

Chosen option: 1. Words do not wait for a voice. Option 3 saves about 100 kB per language in the bundle
(25 kB compressed), but every lookup is synchronous, and a change of language would wait for a file.

* **Languages**: `en`, `ko`, `ja`, `zh` (Simplified), `fr`, `de` (`LANGUAGES`, `packages/bridge/src/messages.ts`;
  `desk_core::Language`). `desk.language` is `system` or one of them; Settings › General lists each by its
  own name. `system` reads a tag's first part: `zh-Hant-TW` is `zh`, `de-AT` is `de`, `pt-PT` is English.
* **Catalogs**: every `messages` folder of the runtime, the app's page, its shell and the built-in apps
  has all six. `scripts/catalog-lint.mjs` (`just check`) fails a folder that lacks a language, an id or a
  `{parameter}` English has, or a plural form `Intl.PluralRules` asks for. An app without a `messages`
  folder is not judged. `docs/i18n/glossary.md` holds the words, `docs/i18n/apps.md` an app's way in.
* **Eris**: she writes in the desk's language. She hears and speaks Korean on a Korean desk and English
  on any other (`spokenLanguage`). A reply in Japanese, Chinese, French or German is shown as soul text
  and not spoken, and no voice is offered for it. The first run's recordings play in English there.
* **Titles**: an app's English titles are its manifest's, and the check keeps them its English messages.
  In another language the desk reads that language's catalog alone, once per revision of the app. A
  start waits 50 ms for them, then opens with the manifest's titles until they come
  (`app-title-messages.ts`). A change of language gives open windows and registered commands their
  titles at once, in their places.
* **The database app**: its 4,000 messages are a folder of parts per language (ADR 0366), read by the app,
  one request a part, when the desk speaks it. The manifest's `messages` folder holds only the titles, so
  the desk does not read 400 kB for them.
* **Fonts**: a Japanese, Chinese, French or German desk puts fonts of its own before the theme's Korean
  ones (`fontsIn`, `theme.ts`). Those draw Han characters the Korean way and have no `é`. English and
  Korean keep theirs. The compositor's chrome falls back as the OS does.

### Consequences

* Good: a new language is its catalogs and one entry in two lists; the check names what is missing.
* Bad: each new word is six texts. A change that adds one adds all six, or `just check` fails.
* Bad: the runtime's bundle holds all six.
* Neutral, still English or Korean and English: the palette's search keywords, lines Eris matches without a
  model (`eris/look.ts`, `propose/`), hands-free outcome lines, `desk.describe`, titles and settings that
  a manifest writes without a message, and the apps without a `messages` folder.

### The core's words (2026-12-23)

Of the 1,172 commands a desk in Korean lists, 38 were still in English: those the core registers, and those
of the connector apps, which have no page to name them. So were the core's notices.

* **Catalogs**: `crates/desk-core/messages/` has all six, for the core's own commands
  (`core.commands.<its id in camel case>`) and its notices. `desk_core::messages` reads them, and the shell's
  as well (ADR 0276): one lookup, `messageText`'s.
* **Where**: the core names a command as it answers a person (`core_words.rs`): the command list, a view's
  catalog, Eris's acts, the steps of her work, a call a routine holds, an agent's run. Its own go by its
  catalogs. An app's go by the app's catalog while they still have the manifest's English title; one that the
  app or the runtime named otherwise keeps that name.
* **Still English**: what is registered, so what a brain's tools and their ranking read (ADR 0495), errors and
  the logs. Describe's window speaks the desk's language; its answer to a program stays English.
* **The check** reads `crates/` too, and fails an app with a catalog that leaves a window or a command
  without a `titleMessage`.

## More Information

Three places in `specs/` still say Korean and English. A maintainer edits them:

* `specs/app/v0/README.md`, lines 38-39: `desk.language` is `system`, `en`, `ko`, `ja`, `zh`, `fr` or `de`.
* `specs/runtime/v0/eris-voice.md`, lines 6-8: Eris writes in the desk's language, and hears and speaks
  Korean on a Korean desk, English on any other.
* `specs/runtime/v0/eris-voice.md`, line 26: the recordings are in the language she speaks.

Tests: `scripts/catalog-lint.test.mjs`, `packages/bridge/src/messages.test.ts`, `packages/runtime/src/{retitle,
app-title-messages,theme}.test.ts`, `eris/{mouth,talk,talk.handsfree,local-voice}.test.ts`,
`apps/onboarding/tests/recordings.test.ts`, `desktop/desk/shell/tests/words.rs`,
`crates/desk-core/tests/{brain_choice/language,command_names,core_notices}.rs`, e2e
`packages/runtime/e2e/languages.spec.ts`.
