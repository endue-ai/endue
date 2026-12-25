# desk-intent

What a short line for Eris asks, and which control a step means, without a turn of the brain (ADR
0462, ADR 0472, ADR 0971). endue AI's decision model picks one of the desk's choices. No network.

## Public API

- `Catalogue::builtin()` (`catalogue.json`): rows of an agent command and its arguments (`$app`,
  `$app?`, `$on`, `$number`, `$site`, and `$line` for the person's words), one English sentence saying when to choose it, the values it needs,
  what Eris says once it ran (`said`, per language) and example lines; `hers` marks an act of Eris's in another app (ADR 0985); `chat` holds lines that must
  reach the brain. `Own::builtin()` (`ours.json`): what the same words do in the desk's own windows, each act a command of the desk's; no model is told of them (ADR 0999), and `counted` is what is said of one that does it so many times (ADR 1001). `Row::fill` puts the values in. A row that needs a site is a choice only for a line that names one, and is told with it (`Row::told`). `There::of((line, lang), running, closed)` is what a line may mean: the apps that run, of the others those it names, and the site it names (ADR 0988).
- `questions(catalogue, line, there)`: the `DecisionRequest`, at most five questions: `action`
  (each row and `chat`), `app` (the apps under `a1`, `a2`..., `none` and `other`), `on`, `way`
  (`words` or `desk`) and `depth`. `hint(decision, catalogue)`: what a decision that picked
  nothing says of the turn (ADR 0730, ADR 0799). `foresight(...)` adds `finished` (`done` or
  `more`) for a line still being said, `finished(decision)` reads it, and `line_key` is what a
  final line shares with the same words heard before (ADR 0800). `met_request(line, steps,
  answer)` asks whether a turn did all its line asked; `met` reads it (ADR 0801).
- `which_control(step, around, controls)`: which control of a window a step means (ADR 0971), and
  `which_control_again(..., first)` once more among the likeliest of a large one (ADR 1007);
  `which_tool(line, around, tools)`: which tool of the app in front a line means (`tools.json`, not asked yet). `picked_control` and `picked_tool` read the pick and how sure it is.
- `rules(line, facts)`: step two, why a line goes to the brain before any model is asked.
- `read(decision, catalogue, thresholds, (line, lang), there, took, deadline)`: a `Way::Pick` to run,
  or `Way::Brain(reason)`. A number is read from the line by code (`number_in`); `lang` is what
  desk-spoken's `language_of` says of the line (ADR 0983).
- `Thresholds::builtin()` and `ControlThresholds::builtin()` (`thresholds.json`,
  `control-thresholds.json`, by the question asked): per language, the model version scored, its
  threshold and the stricter one for any other version; `null` skips the decision model. `score` (each answer read as the desk reads it, `Recorded::act`),
  `score_controls` and `score_tools` make them from what desk-platform's examples `score_*` recorded; `tried` says how the fixed limits of `finished` and `met` do on `ends()` and `turns()` (`score_ends`).
- `Decide`, the client (desk-platform's `Platform`; `ready` as a line begins, ADR 0982), `FakeDecisions`
  for tests; `ask_within` waits so long at most while the call runs on (`Asked::Came` or `Late`).
- The relay's bodies: `DecisionRequest`, `Decision` (`UNSERVED`: endue AI has no relay), `ChoiceAnswer`.

## Test

```bash
cargo test -p desk-intent
```

`tests/catalogue.rs` checks each row against the schemas `apps/*/app.json` declare.
