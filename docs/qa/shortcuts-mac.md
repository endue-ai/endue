# The person's Shortcuts and HomeKit scenes on a Mac

What #1287 (ADR 0640) and #1313 (ADR 0642) check automatically, and what a person checks by hand on a Mac. The tests run
on a fake `Shortcuts`; only a Mac has `/usr/bin/shortcuts` and the person's Home.

## Automatic

| What | Where | Runs |
| --- | --- | --- |
| `shortcuts list` lines read, run arguments by identifier, output kept as text, the fake, the answer off macOS | `crates/desk-sys/tests/shortcuts.rs` | `cargo test -p desk-sys --features shortcuts --test shortcuts` |
| A chosen shortcut is a command in its tier, taken off when unchosen, the list with the choice, an agent waits only for `ask` | `crates/desk-core/tests/shortcuts.rs` | `cargo test -p desk-core --test shortcuts` |
| The person's phrase or the name with a run word runs it without the brain, its output is what Eris says, two claims go to the brain, hands-free first | `crates/desk-core/tests/shortcut_phrases.rs` | `cargo test -p desk-core --test shortcut_phrases` |
| The page lists, keeps the choice, renames, runs Try, says where to turn off macOS | `apps/shortcuts/tests/*.test.ts` | `pnpm exec vitest run apps/shortcuts` |
| Stop everything ends a held run and names it, the person's phrase run too; a run while halted is refused until resume | `crates/desk-core/tests/shortcuts_halt.rs`, `crates/desk-sys/tests/shortcuts.rs` | `cargo test -p desk-core --test shortcuts_halt` |

## By hand: macOS

Before: in Home, a scene (say "Movie night") that dims a light; in Shortcuts, a shortcut "영화 모드"
that sets it, and one "Weather" that ends with Show Result or Stop and Output.

- [ ] Open Shortcuts in the desk: every shortcut of this Mac is listed by name. Refresh after
      adding one in Shortcuts lists it.
- [ ] Turn "영화 모드" on: it asks first. Ask Eris in words of your own ("영화 볼 수 있게 조명 맞춰 줘"):
      she finds the shortcut and a card waits for the yes; after it the scene is set.
- [ ] Set it to Run at once and ask again: it runs with no card.
- [ ] Give it the words "불 꺼, movie time". Type "불 꺼" on the talk line: the scene is set at once,
      Eris says she ran it, and no window opens. Say "movie time" hands-free: the same.
- [ ] Say "Weather 실행해": Eris says what the shortcut printed.
- [ ] Try on the page runs it and shows what it printed.
- [ ] Rename "영화 모드" in Shortcuts and open the page again: the row and Eris's command take the new
      name, and the words still run it.
- [ ] Turn it off: "불 꺼" goes to Eris as an ordinary line, and no agent finds the shortcut.
- [ ] A shortcut that asks a question: it waits in Shortcuts, and after 60 s the desk says it timed
      out.
- [ ] Start a shortcut that waits (a Wait 30 seconds step) by its words, then say "전부 멈춰": it
      ends at once, Eris names it among what stopped, and "불 꺼" is refused until Resume.
- [ ] On Windows or Linux the page says Shortcuts are on macOS only and points to Local MCP servers.
