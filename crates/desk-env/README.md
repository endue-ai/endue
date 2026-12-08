# desk-env

Every environment variable endue reads, in one table, read through accessors of its kind (#922).
`docs/environment.md` is the table as a page and `desk env` prints it with what each variable is set
to. Layer: Rust, below every other crate; it depends on nothing.

## Public API

- A constant for each variable, with the variable's name: `DESK_SAFE.on()`, `DESK_STALL_RESTART.get()`,
  `DESK_CATCH_UP.get()`, `HOME.get()`, `LANG.get()`. Each also has `name()`, `default()` and `os()`.
- The kinds: `Flag` (off when unset, empty or `0`), `Number`, `Words` (one of a few), `Path`, `Text`.
  A number or a word that does not parse is none, and one line says so.
- `named(name)`: a variable only the running program knows the name of. A `DESK_` or `ENDUE_` name
  that the table lacks is not read.
- `say_with(say)`: where those lines go: the desk's log (`desk-boot`), or stderr as the CLI writes it.
- `table()`: every `Var` (`name`, `kind`, `words`, `default`, `who`, `what`; `takes()`, `shown()`,
  which hides a secret, and `check()`). `page()`: the table as Markdown.

## Adding a variable

Add it to the list in `src/table/` of whom it is for, in order of its name: its comment is what the
page says it does. Then run `just codegen`. Code that ships reads no variable any other way
(`clippy.toml`); tests may.

## Testing

```bash
cargo test -p desk-env
```

`tests/table.rs` compares the table with the variables the sources name; `tests/page.rs` the page with
the table. The unit tests cover what each kind reads and what is shown.
