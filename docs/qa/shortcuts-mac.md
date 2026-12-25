# The person's Shortcuts and HomeKit scenes on a Mac

What #1287 (ADR 0640), #1313 (ADR 0642) and #1094 (ADR 0900) check automatically, and what a person checks by hand on a Mac. The tests run
on a fake `Shortcuts`; only a Mac has `/usr/bin/shortcuts` and the person's Home.

## Automatic

| What | Where | Runs |
| --- | --- | --- |
| `shortcuts list` lines read, run arguments by identifier, output kept as text, the fake, the answer off macOS | `crates/desk-sys/tests/shortcuts.rs` | `cargo test -p desk-sys --features shortcuts --test shortcuts` |
| A chosen shortcut is a command in its tier, taken off when unchosen, the list with the choice, an agent waits only for `ask` | `crates/desk-core/tests/shortcuts.rs` | `cargo test -p desk-core --test shortcuts` |
| The person's phrase or the name with a run word runs it without the brain, its output is what Eris says, two claims go to the brain, hands-free first | `crates/desk-core/tests/shortcut_phrases.rs` | `cargo test -p desk-core --test shortcut_phrases` |
| The page lists, keeps the choice, renames, runs Try, says where to turn off macOS | `apps/shortcuts/tests/*.test.ts` | `pnpm exec vitest run apps/shortcuts` |
| A shortcut linked to a setting (Night Shift, True Tone, keyboard brightness, Low Power Mode, Bluetooth, do-not-disturb) runs when that setting is asked for, for whoever asked and in its own tier; with none, the pane and the page that links one | `apps/system/tests/standin.test.ts`, `apps/shortcuts/tests/view.test.ts`, `crates/desk-core/tests/shortcuts_stand_in.rs` | `pnpm exec vitest run apps/system/ apps/shortcuts/`, `cargo test -p desk-core --test shortcuts_stand_in` |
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
- [ ] In Shortcuts, make "Night Shift on" with the action Set Night Shift (macOS 13.3 or later). On the
      page, have it stand in for Night Shift, "Turns it on". Ask Eris "나이트 시프트 켜 줘": the screen
      turns warm, and she says which shortcut ran. "꺼 줘" offers the Displays pane and the page, and
      runs nothing.
- [ ] Make one that reads its input (If Shortcut Input is `on`, Set Low Power Mode on; Otherwise off),
      link it to Low Power Mode with "Follows its input", and ask for both.
- [ ] Look for actions that set Bluetooth, a Focus and the keyboard's brightness in Shortcuts on this
      macOS, and write down which are there: ADR 0900 has only Night Shift, True Tone and Low Power
      Mode confirmed.
- [ ] On Windows or Linux the page says Shortcuts are on macOS only and points to Local MCP servers.
