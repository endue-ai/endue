# desk-tidy

What Eris learns of a person from what they say to her, by a model on this computer (ADR 1008). Layer:
Rust core (`docs/architecture.md`). It asks and checks; what is kept, and when it runs, is desk-core's.

## Public API

- `Asks`: a model that answers a `Question` (system text, user text, a JSON Schema, the most tokens) as
  JSON, or says why not (`NoAnswer`: stopped, gone, unread). desk-core gives one on Ollama
  (`desk_brain_local::OllamaOnce`).
- `readable(line)`: the person's own words in a line, or nothing: not what is quoted, pasted, code or
  dictated for somebody else, and no line that names a password, a card or an account.
- `learn(model, line)`: up to three `Learned { fact, words }`, the facts in the line that last. Each one
  rests on words that are in the line (`grounds.rs`), in the line's script, with no number and no name of
  the model's own, and stood a second question of its own (`holds.rs`): said so, and true for long.
- `meet(model, old, new)`: `Same`, `Changed` or `Both`, how a new note goes with one that is there. Where
  the model says otherwise with the two turned round, both stay.
- `Exam::of(languages)`, `take(model, each)`: the questions of `exam/` in the desk's six languages and a
  `Report`. `Report::passes`: at most one question in twenty teaches what is not so, loses what was said
  or has no answer, and half of the facts are found. A model that does not pass writes nothing.
- `mark()`: the mark of all of these texts. An exam passed under another mark counts no more.

## Testing

```bash
cargo test -p desk-tidy
cargo run --release -p desk-tidy --example score -- gemma4:e4b-it-qat   # needs Ollama with the model
```

`exam/lines.txt` and `exam/notes.txt` say how they are read. No line of them may be an example in the
questions (`shown/` by language, `src/holds.rs`, `src/meet.rs`), and the numbers of the models tried are
in the ADR. After a change of a question, score the models again.
