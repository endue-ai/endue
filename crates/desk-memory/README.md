# desk-memory

Eris's memory on this computer (specs/memory/v0, ADR 0095): facts in `facts.yaml`, episodes in
`episodes/<YYYY-MM>.jsonl`, and a SQLite FTS5 index (`index.sqlite`) derived from both. The files are
the truth: a hand edit or a synced file is read on the next call, and the index is built again when the
files' fingerprint (name, size, time) differs from the one it was built from. Layer: Rust core.

## Public API

- `Memory::open(dir)`: the memory in `dir`, made when missing; a `facts.yaml` from a newer desk is
  `MemoryError::Invalid`. `with_clock` replaces the system clock, for tests.
- Facts: `remember(text, tags, by)`, `edit(id, text, tags)`. Episodes: `record(asked, answered,
  steps, by)`, filed under the month it ends in, by `DESK` for what the desk did with no model;
  `turns(limit)`: the newest without those (ADR 0995).
- `get(id)`, `list(kind, limit, cursor)` (newest first; `Page { entries, next }`), `search(query,
  kind, limit)` (any word of the query as a prefix, best first, with a snippet), `recall(line,
  kind, limit)` (two of search's hits, then the closest in meaning, then the other hits and what a
  Korean and English concept table finds, ADR 0619, ADR 0994).
- `understand(meaning)` takes the model that tells what an entry means (`Meaning`; `desk-meaning` has
  one), `read_along(..)` reads what is kept on a thread of its own, `earlier(line, besides, limit)`
  finds older turns that bear on a line. With no model `recall` goes by words (ADR 0994).
- `forget(id)` and `forget_all(kind)`: gone from the file and the index in the same call; they
  answer how many went.
- `learned::Lessons` (trait) and `LocalLessons::open(dir)`: `learn(Lesson, by)`, `lessons(kind)`,
  `judge(id, worked)`, `forget_lesson(id)`, `score(..)`, `ranking(app, verb)`, `compact()`. Versions
  append to `lessons/<device>.jsonl` and merge with another computer's files (ADR 0443); scores stay
  in `local/`. `forgotten(dir)` lists the tombstones `forget` leaves in `gone/`.
- `MemoryError`: `NotFound`, `Invalid`, `Io`.
- `seen::Seen::open(dir)` (ADR 0852): what was on screen, `seen.sqlite` in a folder of its own: `keep`, `search` (FTS5 `trigram`, Korean inside words), `get`, `forget_since`, `forget_all`, `prune`, `status`; 7 days after last seen. `seen::amounts`, `cheapest`.

desk-core serves it on the bridge (`Core::with_memory_dir`, `memory.*`, `record_episode`).

## Testing

```bash
cargo test -p desk-memory
```

`tests/store.rs` covers the entries on disk and in the index, `acts.rs` the desk's own turns, `recall.rs`
and `meaning.rs` recall, `learned.rs` lessons and their merge, `seen.rs` what was on screen.
