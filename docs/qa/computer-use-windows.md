# Computer use on Windows: the by-hand checklist

How a person checks that Eris sees and operates other apps on Windows (#1124, ADR 0490). The driver's
pure parts (key codes, roles and actions, integrity levels, coordinates, pixels, launch names) are unit
tests that run on every OS in `cargo test -p desk-computer`. Nothing else of it runs in CI: no runner
has a Windows desktop session. Run this list on Windows before approving a change to
`crates/desk-computer/src/windows/`, and write what you saw at the end.

## Before you start

- Windows 10 22H2 or Windows 11, signed in to a desktop session, the screen unlocked.
- Two monitors if you have them: the second one left of the primary, at another scale (150 %).
- Notepad and one app run as administrator (right-click a terminal, Run as administrator).
- The desk itself run normally, not as administrator.

## The real-OS tests

```powershell
cargo test -p desk-computer --test windows -- --ignored --test-threads=1
```

| Test | Expect |
| --- | --- |
| `the_permissions_are_granted_on_windows` | both granted; the executable's name |
| `the_displays_and_the_window_list_are_read` | the primary display first at (0, 0), every scale 1; windows on screen with titles |
| `the_running_apps_are_listed` | `explorer.exe` among them; at most one active |
| `a_screenshot_of_the_primary_display` | a PNG at most 1280 wide; a window's shot covers that window's bounds |
| `the_foreground_apps_tree_is_read` | `AXApplication` at the root, at most 200 elements |
| `notepad_is_driven_end_to_end` | Notepad opens, `안녕하세요, endue 1` appears in it and is read back, Notepad closes without saving. It moves the pointer and focus: keep your hands off |

## By hand, through Eris

Ask Eris each line in the desk; approve the cards. Tick what holds.

- [ ] "Take a look at my screen": the screenshot shows the primary display, sharp, not offset.
- [ ] With two monitors: a screenshot of the second display shows that display; a click Eris aims at a
      button there lands on it (scaled monitors included).
- [ ] "Open Notepad": Notepad launches; asked again, the same Notepad comes forward.
- [ ] "Type 안녕하세요 and 日本語 and an emoji 😀 in Notepad", once with the Korean IME on and once
      off: the text appears as written, nothing composed twice.
- [ ] "Press ctrl+a, then ctrl+c": all text is selected and copied (paste somewhere to check).
- [ ] Arrows, Home, End, Page Up and Page Down move the caret, not the number pad's digits.
- [ ] "Scroll down five lines" over a long page scrolls down; "scroll right" scrolls right.
- [ ] "Double-click the word endue" selects the word.
- [ ] Number the controls of the Settings app: numbers sit on its buttons; "press 3" presses it.
- [ ] Find a field by its name in Settings' search and set its value: the value shows.
- [ ] "Open the File menu in Notepad" expands it; its items are then in the tree and one can be pressed.
- [ ] A checkbox reads `1` or `0` as its value; pressing it flips it.
- [ ] A slider steps up and down with increment and decrement.
- [ ] "Minimize Notepad", then "bring Notepad back": it hides, then comes back in front.
- [ ] "Quit Notepad" with unsaved text: Notepad asks to save; nothing is lost without the person.
- [ ] The app run as administrator: a click, typing, reading its tree and quitting it each answer that
      the app runs as administrator and the desk does not; nothing is typed into it.
- [ ] The stop key during a long typed text ends it at once; no key stays held (try Shift).
- [ ] A UAC prompt or the lock screen in front: input answers that Windows took fewer inputs.

## Known limits

- Coordinates are physical pixels (ADR 0490): on a 150 % monitor a button 100 logical pixels wide is
  150 wide in what Eris reads and clicks.
- Classic menus show their items only once opened; store apps' windows belong to
  `ApplicationFrameHost.exe`, so such an app is listed under that name.
- A launch names a program file (`notepad.exe`), not a path.

## Seen on a real desk

Not yet run. Write the date, the Windows version, the monitors and what failed here.
