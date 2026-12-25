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
  `number` and `chord` read spoken numbers and keys; `phrases(lang)` lists what can be said and
  `examples(lang)` how a number is. The mouse's lines are in one table for all six (`grammar/pointer.rs`,
  ADR 0900); `called(name, lang)` gives "저장" for "저장 버튼을". `press(line, lang, &Context)` reads a line that
  only asks to press something: what, in which app, and whether it can mean nothing more (`press.rs`, ADR 0977); `opens(line, lang)` one that only opens or starts an app: what it may be called, the nearest to what was said first (`opens.rs`, ADR 0984), and an agent of the person's (`agents_named(names)` is what each goes by, `agents.rs`, ADR 1001); `nicknamed(names)` adds to the names of each app what people call it besides ("포토샵" for Adobe Photoshop 2026; `apps.rs`, the names in `apps/known.txt`, ADR 0989); `everyday(line, desk, &Context)` one that asks for one small act in everyday words: the act, the app, on or off, the number (`everyday.rs`, the ways to ask in `everyday/*.txt`, ADR 0985; the desk's own windows and its desktops too, ADR 0999, and the agents' windows, ADR 1001); `visit(line, desk, browsers)` one that asks for a web page: its address, what a site is asked to find, the browser and the new tab it names (`visits.rs`, the ways to ask in `visits/*.txt`, the sites in `sites/known.txt`, ADR 0987); `site_named(line, lang, apps)` the one site that stands anywhere in a line, and the apps it names besides (`sites/named.rs`), and `apps_named` the apps that do (`inside.rs`, ADR 0988); `several(line, desk, read)` what a line asks for that asks for several things, cut where its language joins them, each part read by the caller's `read` (`several.rs`, ADR 0992); `weather(line, desk)` one that asks for the weather and nothing else: the day, and the place, which is a town by its name (`weather.rs`, the ways to ask in `weather/*.txt`, the towns in `towns/*.txt` from GeoNames, `NOTICE`; ADR 1002), and `town_in(name, lang)` what a town is called in a language. `answers(line, said)`: whether a line may answer what was just asked. `language_of(line, desk)` tells a line's language by its letters (ADR 0983).
- `Router`: `hear(text, done, &Context) -> Route` (`Run`, `Eris`, `Text`, `Unsure`, `Picked`, `AsSaid`,
  `Answer`, `Wait`, `Ignore`). A line near a command or one of the person's names is a `Question` with
  at most two choices (ADR 0696, `unsure.rs`); the next line answers it; `corrected` puts taught words right. It keeps the `Mode` (`Command`, `Dictation`, `Resting`, `Named`), runs a partial line
  early only when no longer line can change it, hears an `Answer` only while `set_asking(true)`, and
  holds learned phrases (`teach`, `forget`, `expand`). "Stop everything" (`StopAll`) and "resume"
  (`ResumeAll`, ADR 0620) are heard in every mode "stop" is; a partial "stop" runs at once and its
  final words "stop everything" run `StopAll` too.
- `Connector::parse(yaml)`, `Connectors::verbs(front)` (every verb an app answers to), `has(app, verb)` (its own) and
  `Connectors::resolve(front, verb) -> Resolution`: a verb's `Ladder` of `Path`s (`Api`, `Menu`, `Element`,
  `Keys`, the most direct first) in the app in front, the general ladder for an app without a connector, or
  `Eris`. `Ladder::about(said)` puts what the verb was said about into its paths; `builtin()` is `connectors/`.
- `tier(&Command, Facts) -> Tier` (`Now`, `Confirm`, `Code`), `tier_all`, `verb_tier`: what an act
  waits for. The table decides; a connector may raise a shared verb's tier, never lower it;
  `press_tier(title)` makes pressing what sends, pays or destroys take the number. `shown(heard,
  &Outcome, lang) -> Shown`: the one line and mark the person sees.

Connector files are in `connectors/`: `app`, `names` (in each language where they differ) and, per verb, `paths` (`api` with `args`, `menu`,
`element` with `role`, `keys` with `then: type|type-enter`) and an optional `tier`.

## Testing

`cargo test -p desk-spoken`: `tests/grammar.rs` (one table in all six languages), `tests/route.rs` (partials, modes, learned phrases,
answers), `tests/connector.rs` (ladders, refused files), `tests/tier.rs`, `tests/halt.rs`, `tests/unsure.rs` (questions back), `tests/pointer.rs` (clicks and drags), and each module's own tests.
