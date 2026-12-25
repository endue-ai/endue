# desk-meaning

What a text means, as a vector (ADR 0994): the closer two vectors, the closer the texts are in meaning,
also when they share no word or are in two languages. Eris's memory (`desk-memory`) finds a fact or an
earlier turn by it. The model is hotchpotch's Bekko Embedding v1 a25m, thirteen layers of mmBERT, read
from the author's own GGUF file and run on one core of the CPU in pure Rust. Its layers stay in memory a
byte a number (33 MB with the words); the table of words stays in the file and is read a row at a time.
Nothing leaves the computer.

desk-voice downloads the model once Eris remembers enough to look for, unless the person turned it off or
removed it in Settings, pinned to its Hub commit and SHA-256, into the desk's data folder
(`eris-meaning`); this crate checks the hash again before it reads the file. Licences: `NOTICE` (MIT,
Yuichi Tateno, and mmBERT's authors).

## Public API

- `Reader::open(path)`, `Reader::vector(text)` (384 numbers at unit length, from the text's first `MOST`
  words), `Reader::words(text)`; `closeness(a, b)`, 1 for the same meaning.
- `Installed::here()`: the model in use as desk-memory's `Meaning`, checked against `pinned()` and
  loaded once per version; without a model it says so and recall goes by words.
- `NOTICE`: the licences in full, as Settings shows them.

## Testing

```bash
cargo test -p desk-meaning
# With the model file: the ids and vectors of tests/reference.jsonl, and how long a text takes.
DESK_MEANING_MODEL=bekko-embedding-v1-a25m-Q8_0.gguf cargo test -p desk-meaning --release --test model
# How many lines of tests/recall find what they are about, by words and with the model.
cargo run -p desk-meaning --release --example measure -- bekko-embedding-v1-a25m-Q8_0.gguf
```

`tests/reads.rs` reads a small made-up model. `tests/recall` holds the made-up memories in six languages
and `compare.py`, which compares other models on them.
