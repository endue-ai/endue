# desk-shell-bundle

Assembles the desk's development app on macOS, `target/bundle/endue.app`, from binaries already built:
the shell's program and its helper, CEF's framework, the built page, Eris's voice helper and a link to
the repository's `apps/`. A release's packages are made by `../packager` instead.

It is a package of its own so that building the shell compiles each crate once. Cargo compiles a crate
again for each set of features and turns on what every package of one command asks for: the `cef`
crate's own bundler, behind a feature of the shell, made it compile the shell and 200 crates under it a
second time after every change. So this one asks for no feature the shell's crates do not have on, and
is built with the shell, in the same command.

## Usage

```bash
just build-shell                                            # both, then the app, signed
cargo build -p desk-shell -p desk-shell-bundle --bins       # both; add --release
target/debug/desk-shell-bundle [out-dir] [debug|release]    # target/bundle and debug, unless named
```

It prints the app's path. `CARGO_TARGET_DIR` says where the binaries are, `CEF_PATH` where CEF is.
Another app at the destination stays; a development build made before is replaced in one step, so a
desk that runs from it goes on. On Linux and Windows it only says that they need no bundle.

## Testing

```bash
just check-shell                      # with the shell
cargo test -p desk-shell-bundle       # alone: compiles what it shares with the shell once more
```

The tests lay an app out from stand-ins: the helpers' names are a release's, macOS finds the words for
its privacy prompts, nothing asks for file quarantine (ADR 0844), and an app of someone else's stays.
