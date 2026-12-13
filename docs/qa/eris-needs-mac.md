# What Eris needs, on a Mac

What #1317 (ADR 0643) checks automatically, and what a person checks by hand. The tests run on the
fake system, microphone, camera, calendar and contacts; only a real computer has the system's
permissions and their pages.

## Automatic

| What | Where | Runs |
| --- | --- | --- |
| Each need's state from its source, a need without its source is unsupported, Open opens its page, only the desk calls | `crates/desk-core/tests/system_access.rs` | `cargo test -p desk-core --test system_access` |
| Each permission's page address on macOS and Windows | `crates/desk-sys/src/system/more.rs` | `cargo test -p desk-sys --lib system::more` |
| Features from needs, her answer in six languages, the question heard and nothing longer, the desk's commands | `packages/runtime/src/eris/abilities.test.ts` | `pnpm exec vitest run packages/runtime/src/eris/abilities.test.ts` |
| "뭐 할 수 있어?" runs at once on the talk line, brain or not | `packages/runtime/src/propose/route.test.ts` | `pnpm exec vitest run packages/runtime/src/propose` |
| Settings › Eris voice lists each permission with its uses, state and Open, and reads again on focus | `packages/runtime/src/settings-ui/eris-needs.test.ts` | `pnpm exec vitest run packages/runtime/src/settings-ui/eris-needs.test.ts` |

## By hand: macOS

Before: a signed build of the desk (`scripts/dev-sign-macos.sh`), with Accessibility allowed and
Contacts never asked.

- [ ] Settings › Eris voice › What Eris needs lists Microphone, Speech Recognition, Accessibility,
      Screen Recording, Camera, Calendar, Reminders, Contacts, Automation and Notifications, each with
      what it is for. Accessibility says Allowed; Contacts says Asks on first use.
- [ ] Opening Settings asked for nothing: no system prompt appeared.
- [ ] Turn Accessibility off in System Settings, come back to the desk: the row says Not allowed and
      has Open. Open shows Privacy & Security › Accessibility.
- [ ] Open on Microphone, Camera, Screen Recording, Calendar, Contacts, Automation and Notifications
      each shows its own page.
- [ ] Type "뭐 할 수 있어?" on the talk line: Eris says what she can do now and that allowing
      Accessibility would let her see the screen and use apps. With her voice on she says it aloud.
- [ ] Allow Accessibility again and ask "What can you do?": she says every permission she uses is
      on (or names only the ones still off).
- [ ] "뭐 할 수 있어? 메일 정리 좀 해 줘" goes to Eris as an ordinary line.

## By hand: Windows

- [ ] Settings lists the permissions; Accessibility, Screen Recording and Automation say Not on this
      computer or Allowed and have no Open where Windows has no page.
- [ ] Open on Microphone shows Settings › Privacy & security › Microphone.
