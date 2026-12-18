# desk-intent

What a short line for Eris asks, without a turn of the brain (ADR 0462, ADR 0472). The desk holds
the choices; endue AI's decision model only picks one and says how sure it is. No network here.

## Public API

- `Catalogue::builtin()` (`catalogue.json`): rows of an agent command and its arguments (`$app`,
  `$app?`, `$on`, `$number`), one English sentence saying when to choose it, the values it needs,
  what Eris says once it ran (`said`, per language) and example lines; `chat` holds lines that must
  reach the brain. `Row::fill` puts the values in.
- `questions(catalogue, line, apps)`: the `DecisionRequest`, at most five questions: `action`
  (each row and `chat`), `app` (running apps under `a1`, `a2`... and `none`), `on`, `way`
  (`words` or `desk`) and `depth`. `hint(decision, catalogue)`: what a decision that picked
  nothing says of the turn (ADR 0730, ADR 0799). `foresight(...)` adds `finished` (`done` or
  `more`) for a line still being said, `finished(decision)` reads it, and `line_key` is what a
  final line shares with the same words heard before (ADR 0800). `met_request(line, steps,
  answer)` asks whether a turn did all its line asked, its work as `context`; `met` reads it
  (ADR 0801).
- `rules(line, facts)`: step two, why a line goes to the brain before any model is asked.
- `read(decision, catalogue, thresholds, line, apps, took, deadline)`: a `Way::Pick` to run, or
  `Way::Brain(reason)`. A number is read from the line by code (`number_in`); the language is
  Korean when the line holds Hangul (`language_of`).
- `Thresholds::builtin()` (`thresholds.json`): per language, the model version scored, its
  threshold and the stricter one for any other version; `null` skips the decision model.
- `score(lang, recorded)`: the thresholds from recorded answers to the examples. desk-platform's
  `score_decisions` example records them against endue AI.
- `Decide`, the client (desk-platform's `Platform`), `fake::FakeDecisions` for tests; `ask_within`
  waits so long at most while the call runs to its end (`Asked::Came` or `Asked::Late`).
- The relay's bodies: `DecisionRequest`, `Decision` (`Decided`, `Undecided`; `UNSERVED` is the
  desk's own reason for a relay endue AI does not serve), `ChoiceAnswer`.

## Test

```bash
cargo test -p desk-intent
```

`tests/catalogue.rs` checks each row against the schemas `apps/*/app.json` declare;
`tests/score.rs` reads recorded answers from `tests/fixtures/recorded.json`.
