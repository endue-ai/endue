# desk-spoken

What a heard line means (ADR 0442): the first part of hands-free use. A line that fits the command
grammar becomes a command at once, with no model; only what the grammar does not cover goes to Eris.
Layer: Rust core. It knows no OS: callers hear the words, act on the computer and draw the result.

## Public API

- `parse(line, lang, &Context) -> Parsed`: a `Command`, a `Choose` of the closest apps when an app's
  name was misheard, or `Unknown`. `Lang` is `Ko` or `En`; `Context` lists the apps a line may name.
  `number` and `chord` read spoken numbers and keys; `phrases(lang)` lists what can be said.
- `Router`: `hear(text, done, &Context) -> Route` (`Run`, `Eris`, `Text`, `Choose`, `Answer`, `Wait`,
  `Ignore`). It keeps the `Mode` (`Command`, `Dictation`, `Resting`, `Named`), runs a partial line
  early only when no longer line can change it, hears an `Answer` only while `set_asking(true)`, and
  holds learned phrases (`teach`, `forget`, `expand`).
- `Connector::parse(yaml)` and `Connectors::resolve(front, verb) -> Resolution`: a verb's `Ladder`
  of `Path`s (`Api`, `Menu`, `Element`, `Keys`, the most direct first) in the app in front, the
  general ladder for an app without a connector, or `Eris`.
- `tier(&Command, Facts) -> Tier` (`Now`, `Confirm`, `Code`), `tier_all`, `verb_tier`: what an act
  waits for. The table decides; a connector may raise a shared verb's tier, never lower it.
- `shown(heard, &Outcome, lang) -> Shown`: the one line and mark the person sees.

A connector file:

```yaml
app: com.apple.Safari
names: [Safari, 사파리]
verbs:
  back:
    paths:
      - api: history.back
      - menu: [History, Back]
      - keys: "cmd+["
```

## Testing

`cargo test -p desk-spoken`: `tests/grammar.rs`, `tests/route.rs` (partials, modes, learned phrases,
answers), `tests/connector.rs` (ladders, refused files), `tests/tier.rs`, and each module's own tests.
