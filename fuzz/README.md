# fuzz

A search for bytes that break one of the desk's parsers of bytes from outside: the desk socket, a
page's message, an app's `app.json`, a picture, a theme. A parser must answer, with a value or an
error: no panic, in bounded time, holding no more than a fixed multiple of what it read (#927).

```bash
just fuzz                     # the targets, and the parser each is for
just fuzz event_stream 60     # one of them, for a minute; the first run builds for some ten
```

| Where | What |
|---|---|
| `crates/*/src/fuzzing.rs` | what must hold for any bytes given to a parser of the crate, and the tests that it does for some thousand of them (`just test-unit`) |
| `fuzz/properties.rs` | what those tests share: any bytes, and good ones with parts cut, doubled, swapped or flipped |
| `fuzz/pieces.rs` | a stream cut into pieces, which must be read as it is whole |
| `fuzz/src/bin/` | a libFuzzer program per parser, which calls the same function |
| `fuzz/seeds.mjs` | what each starts from: the vectors under `specs/`, and the crates' own cases |
| `scripts/fuzz.mjs` | `just fuzz`, with the nightly compiler libFuzzer needs |

Bytes it fails on are written to `target/fuzz/`. Keep them as a case of the parser's own tests, with
the fix. A new parser of bytes from outside gets a function in its crate's `fuzzing.rs`, a test there, a
program and seeds here, and a line in `scripts/fuzz.mjs`.
