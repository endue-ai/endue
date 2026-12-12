# desk-spoken

What a heard line means (ADR 0442): the first part of hands-free use. A line that fits the command
grammar becomes a command at once, with no model; only what the grammar does not cover goes to Eris.
Layer: Rust core. It knows no OS: callers hear the words, act on the computer and draw the result.

## Public API

- `parse(line, lang, &Context) -> Parsed`: a `Command`, a `Choose` of the closest apps when an app's
  name was misheard, or `Unknown`. `Lang` is one of the desk's six (`Ko`, `En`, `Ja`, `Zh`, `Fr`,
  `De`; `Lang::ALL`, `code`, `from_code`), each with its own rules in `src/grammar/` saying the same
  commands; `Context` lists the apps, the person's names and their phrases a line may name. A line that is no command as said is read
  again without its request words ("좀", "줘", "please", "bitte"; `soften.rs`), never for dictation.
  `number` and `chord` read spoken numbers and keys; `phrases(lang)` lists what can be said.
- `Router`: `hear(text, done, &Context) -> Route` (`Run`, `Eris`, `Text`, `Unsure`, `Picked`, `AsSaid`,
  `Answer`, `Wait`, `Ignore`). A line near a command or one of the person's names is a `Question` with
  at most two choices (ADR 0696, `unsure.rs`); the next line answers it; `corrected` puts taught words right. It keeps the `Mode` (`Command`, `Dictation`, `Resting`, `Named`), runs a partial line
  early only when no longer line can change it, hears an `Answer` only while `set_asking(true)`, and
  holds learned phrases (`teach`, `forget`, `expand`). "Stop everything" (`StopAll`) and "resume"
  (`ResumeAll`, ADR 0620) are heard in every mode "stop" is; a partial "stop" runs at once and its
  final words "stop everything" run `StopAll` too.
- `Connector::parse(yaml)`, `Connectors::verbs(front)` (every verb an app answers to) and
  `Connectors::resolve(front, verb) -> Resolution`: a verb's `Ladder`
  of `Path`s (`Api`, `Menu`, `Element`, `Keys`, the most direct first) in the app in front, the
  general ladder for an app without a connector, or `Eris`. `Ladder::about(said)` puts what the verb
  was said about into its paths; `builtin()` is the connectors in `connectors/`.
- `tier(&Command, Facts) -> Tier` (`Now`, `Confirm`, `Code`), `tier_all`, `verb_tier`: what an act
  waits for. The table decides; a connector may raise a shared verb's tier, never lower it;
  `press_tier(title)` makes pressing what sends, pays or destroys take the number.
- `shown(heard, &Outcome, lang) -> Shown`: the one line and mark the person sees.

Connector files are in `connectors/`: `app`, `names` (in each language where they differ) and, per verb, `paths` (`api` with `args`, `menu`,
`element` with `role`, `keys` with `then: type|type-enter`) and an optional `tier`.

## Testing

`cargo test -p desk-spoken`: `tests/grammar.rs` (one table in all six languages), `tests/route.rs` (partials, modes, learned phrases,
answers), `tests/connector.rs` (ladders, refused files), `tests/tier.rs`, `tests/halt.rs`, `tests/unsure.rs` (questions back), and each module's own tests.
