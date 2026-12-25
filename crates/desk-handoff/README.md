# desk-handoff

What the desk's threads pass each other a frame with (#925), free of the GPU and the engine, so a
model checker runs it in every order its threads can run in. The shell's render thread
(`desktop/desk/shell/src/compositor_window/render_thread.rs`) is built on it, and the shell's locks
that are taken one under another (`docs/shell-locks.md`).

## Public API

- `Queue<F, S>`: the frames on their way from the thread that lays them out (`hand`) to the one that
  draws each at its time (`next`), until `stop`; `with` reads and changes what else the two share.
  `Frame` is what the queue knows of a frame: its slot, and whether it brings a scene.
- `Retired<T>`: what no new layout draws, kept until a frame handed since is drawn (`retire`, `handed`,
  `drawn`, `forget`), and the scene laid out that the next frame handed brings (`laid_out`).
- `Ranked<R, T>`: a mutex taken only under locks of a lower `Rank`. A debug build of this crate panics
  where code breaks that; a release build checks nothing. `lock` takes over a poisoned lock.

## Testing

`cargo test -p desk-handoff`, and `just test-loom` before a change to the queue or the retired set:
`tests/loom.rs` under [loom](https://docs.rs/loom), which no other build has. loom has no clock, so
there the wait for a frame's time may end at any moment (`src/sync.rs`).
