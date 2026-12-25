# What Eris needs, on a Mac

What #1317 (ADR 0643), #1347 (ADR 0644) and ADR 0827 check automatically, and what a person checks by hand. The tests run on the
fake system, microphone, camera, calendar and contacts; only a real computer has the system's
permissions and their pages.

## Automatic

| What | Where | Runs |
| --- | --- | --- |
| Each need's state from its source, a need without its source is unsupported, Open opens its page, only the desk calls | `crates/desk-core/tests/system_access.rs` | `cargo test -p desk-core --test system_access` |
| Each permission's page address on macOS and Windows | `crates/desk-sys/src/system/more.rs` | `cargo test -p desk-sys --lib system::more` |
| Features from needs, her answer in six languages, the question heard and nothing longer, the desk's commands | `packages/runtime/src/eris/abilities.test.ts` | `pnpm exec vitest run packages/runtime/src/eris/abilities.test.ts` |
| "뭐 할 수 있어?" runs at once on the talk line, brain or not | `packages/runtime/src/propose/route.test.ts` | `pnpm exec vitest run packages/runtime/src/propose` |
| Settings › Eris › Privacy lists each permission with its uses, state and Open (Allow for one never asked), and reads again on focus | `packages/runtime/src/settings-ui/eris-needs.test.ts` | `pnpm exec vitest run packages/runtime/src/settings-ui/eris-needs.test.ts` |
| Opening a need never asked asks for it; one asked before opens its page | `crates/desk-core/tests/system_access_ask.rs` | `cargo test -p desk-core --test system_access_ask` |
| A failed command whose permission is off brings one offer after the turn, at most once a day | `packages/runtime/src/eris/access-offer.test.ts` | `pnpm exec vitest run packages/runtime/src/eris/access-offer.test.ts` |
| "Eris 설정" walks through what is off, skip, yes, later; offered once when Listening is first on | `packages/runtime/src/eris/setup-walk.test.ts` | `pnpm exec vitest run packages/runtime/src/eris/setup-walk.test.ts` |
| Each page that opens goes to the shell's guide; one asked for, missing or unopened does not | `crates/desk-core/tests/system_access_guide.rs` | `cargo test -p desk-core --test system_access_guide` |
| The guide's panel: which pages get the icon to drag, its words in six languages, the app bundle, the system's window and whether it is in front, where it docks, when it leaves | `desktop/desk/shell/src/settings_guide/tests.rs` | `cargo test -p desk-shell --lib settings_guide` |
| The runtime holds its plain microphone; her name and apps still ask | `crates/desk-boot/tests/own_microphone.rs` | `cargo test -p desk-boot --test own_microphone` |

## By hand: macOS

Before: a signed build of the desk (`scripts/dev-sign-macos.sh`), with Accessibility allowed and
Contacts never asked.

- [ ] Settings › Eris › Privacy › What Eris needs lists Microphone, Speech Recognition, Accessibility,
      Screen Recording, Camera, Calendar, Reminders, Contacts, Automation and Notifications, each with
      what it is for. Accessibility says Allowed; Contacts says Asks on first use.
- [ ] Opening Settings asked for nothing: no system prompt appeared.
- [ ] Contacts has Allow: it shows the system's Contacts prompt; after Allow the row says Allowed.
- [ ] Turn Accessibility off in System Settings, come back to the desk: the row says Not allowed and
      has Open. Open shows Privacy & Security › Accessibility.
- [ ] Open on Microphone, Camera, Screen Recording, Calendar, Contacts, Automation and Notifications
      each shows its own page.
- [ ] Type "뭐 할 수 있어?" on the talk line: Eris says what she can do now and that allowing
      Accessibility would let her see the screen and use apps. With her voice on she says it aloud.
- [ ] Allow Accessibility again and ask "What can you do?": she says every permission she uses is
      on (or names only the ones still off).
- [ ] "뭐 할 수 있어? 메일 정리 좀 해 줘" goes to Eris as an ordinary line.
- [ ] With Accessibility off, ask Eris to click something in another app: after her answer she says
      Accessibility is off and offers to open it. "응" opens Privacy & Security › Accessibility.
      Ask again the same day: no second offer.
- [ ] Type "Eris 설정": she names how many permissions are off and offers the first with what it is
      for. "다음" goes to the next, "응" opens it (or shows the prompt for one never asked),
      "나중에" stops; at the end she says what she can do now.
- [ ] On a fresh desk, turn Listening on and allow the microphone: she offers to go through the
      other permissions, once.
- [ ] Remove the desk from Privacy & Security › Accessibility (−), then Open Accessibility in
      Settings: a dark panel docks under the System Settings window with "Drag endue to the list
      above" and the desk's icon. Drag the icon into the list: endue appears, switched on; the panel
      says Accessibility is on and leaves.
- [ ] The same on Screen Recording (macOS 15: Screen & System Audio Recording).
- [ ] Open Microphone with the microphone denied: the panel says "Turn endue on in the list above",
      with no drag; turning it on closes the panel.
- [ ] With the panel up, click another app: the panel hides; click System Settings: it is back.
      Move or resize the window: the panel follows. Close the window or press the panel's ×: it
      leaves. Nothing ever takes the focus from System Settings.
- [ ] On a desk where the microphone was never allowed in endue, press her orb: only the system's
      microphone prompt shows, never "endue의 권한 요청 · 마이크 사용".

## By hand: Windows

- [ ] Settings lists the permissions; Accessibility, Screen Recording and Automation say Not on this
      computer or Allowed and have no Open where Windows has no page.
- [ ] Open on Microphone shows Settings › Privacy & security › Microphone.
