# How long computer use takes

What an act of Eris's costs in time, where to read it, and how to measure it again (#1094, ADR 0900). None of
these numbers is a gate: they say where time goes, and a change that moves them says so in its pull request.

## Three clocks

| Clock | From | To | Where to read it |
| --- | --- | --- | --- |
| The act itself | the first event | the app shows what it did and has settled | **Computer, "How long acts take"**: each kind of act since the desk started, with its middle time and the one 19 in 20 stay under. Each step of a run holds its own (`raw.computer.steps[].ms`) |
| Eris's call | her call | the answer | `just practice`, the table "Eris's call": the look at the app and the window first, a small picture to compare, the act, and the wait until the window shows it |
| The driver | the desk's order | the last event is out, or the picture is there | `just practice`, the table "act" |

The wait for the person's answer to a card is in none of them, nor is the wait for their hands (ADR 0784) in the
first. The time the model takes to choose its next step is not here either, but for the way to it at the end of the
next section: `just eval-computer <brain>` gives it for each task (`docs/qa/eris-errands.md`), and the voice has its own
(`docs/qa/eris-first-sound.md`).

## Measured

**Linux, 2026-12-22**: a release build in a container with four cores of a Xeon at 2.1 GHz, X11 on a display in
memory of 2560 by 800, no accessibility bus, seven of each.

| Eris's call | Middle | Slowest |
| --- | --- | --- |
| press what changes the window | 277 ms | 284 ms |
| press what changes nothing | 1100 ms | 1112 ms |
| type 40 letters | 217 ms | 225 ms |
| scroll 3 lines | 212 ms | 222 ms |
| drag 240 points | 459 ms | 481 ms |
| look at the display, at most 1280×800 | 24 ms | 26 ms |

| The driver's act | Middle | Slowest |
| --- | --- | --- |
| move the pointer | 0.4 ms | 0.5 ms |
| click | 0.7 ms | 0.8 ms |
| double click | 0.8 ms | 1.0 ms |
| drag 240 points | 133.9 ms | 134.0 ms |
| scroll 3 lines | 0.5 ms | 0.6 ms |
| press a chord | 0.8 ms | 1.2 ms |
| type 40 letters | 0.8 ms | 1.1 ms |
| type 10 Korean letters | 411.2 ms | 413.1 ms |
| list the windows | 0.7 ms | 0.9 ms |
| look at the window | 2.1 ms | 3.4 ms |
| look at the display, at most 1280×800 | 30.2 ms | 31.3 ms |
| look closely at 300×200 points | 0.8 ms | 1.0 ms |

**Before and after ADR 0979**, Linux, 2026-12-24: the same kind of container, a debug build, which compares pictures
slower than the release build above; middle times, two runs of seven each within some minutes.

| Eris's call | Before | After |
| --- | --- | --- |
| press what changes the window | 370 ms | 208 ms |
| press what changes nothing | 1196 ms | 1122 ms |
| type 40 letters | 282 ms | 123 ms |
| type 40 letters right after a press | 279 ms | 150 ms |
| scroll 3 lines | 277 ms | 120 ms |
| drag 240 points | 590 ms | 441 ms |

**macOS, what the system is asked for around an act, before and after ADR 0980**, 2026-12-24: a release build on an
Apple M4 Max with macOS 26.5.1, in use, 41 windows on the screen. Each is the middle of five; the middle of three runs
of each version, taken in turn within a minute.

| The desk asks for | Before | After |
| --- | --- | --- |
| the windows on the screen | 15.0 ms | 1.3 ms |
| every window (227) | 13.1 ms | 4.2 ms |
| what has the keys | 1.4 ms | 1.4 ms |
| a picture of the display, at most 1280×800 | 167.8 ms | 84.1 ms |
| a picture of a window, at most 1280×800 | 165.2 ms | 72.1 ms |
| 300 controls of an app around an act, the middle of seven apps | 37.7 ms | 29.1 ms |
| the same for a look, with what each offers | 37.7 ms | 37.2 ms |
| 300 controls of System Settings around an act | 301.7 ms | 218.1 ms |
| one control by its path, the middle of seven apps | 1.0 ms | 0.7 ms |

ScreenCaptureKit takes 32 to 48 ms for a frame at times and 64 to 84 at others, on the same Mac for the same window.
The pictures above are of a slow time, before and after; in a quick one a picture took 95 to 107 ms before and 37 to
53 after. Reckoned from these, what the desk does around a press that the app shows at once came to about 390 ms and
comes to about 160: seven lists of windows, a picture, two readings of the app and the pause between them.

**macOS, the way to endue AI, on a new connection and on a kept one (ADR 0981)**, 2026-12-25: from Seoul, with the
desk's HTTP client and no model at work, so this is what each request costs on top of the model's own time. The nine in
ten are in brackets.

| A request to | On a new connection | On a kept one |
| --- | --- | --- |
| the models' address | 521 ms (619) | 223 ms (270) |
| the decision model's address | 500 ms (522) | 202 ms (224) |

**Eris's calls on a Mac, and anything on Windows, are not measured yet**: `just practice` takes the pointer and the
keyboard for its three minutes.

## What they say

- Nearly all of a call is waiting for the app to show what it did: the window is read every 40 ms, from the start of
  one reading to the start of the next, until two are alike. An app that answers sooner is told sooner.
- On a Mac an app tells of its controls one message at a time, about a tenth of a millisecond each. System Settings
  takes eight times as long as others.
- What is kept of an act for the person, the replay's last picture and the run's screenshot, is taken once she has
  her answer (ADR 0979), so it is not in the call. A call that comes at once waits for it, two seconds at most.
- An act that changes nothing takes the whole second a slow app is given. That is the price of being told so
  instead of pressing again (ADR 0897); the same act is not sent a third time.
- A drag moves in small steps, as a hand does, because apps miss a jump.
- On X11 a letter the keyboard layout lacks borrows a key first, 40 ms each. A paste takes one step for any text.
- An act whose first event comes while the person has touched the mouse or keyboard waits until they have paused
  for a second. A table's slowest then shows it.

## Measure it again

```bash
just practice                                                   # every check, then both tables
cargo test --release -p desk-core --test practice -- --ignored how_long       # Eris's calls alone
cargo test --release -p desk-computer --test practice -- --ignored how_long   # the driver alone
cargo test --release -p desk-computer --test macos -- --ignored how_long --nocapture   # what a Mac is asked for
cargo test --release -p desk-computer --lib -- --ignored made_of --nocapture           # and what that is made of
curl -s --http1.1 -o /dev/null -w '%{time_total} s, %{num_connects} opened\n' "https://platform.endue.ai/api/v1/llm/models?[1-9]"
```

The two tests of a Mac only read, and take the pointer and the keyboard from nobody. To compare two versions on a Mac,
run them in turn, three times each: a frame's time jumps between its two paces. The last line is the way to endue AI:
the first request opens a connection, and the others go on it.

Use a release build for numbers to keep: pictures are compared pixel by pixel, which a debug build does many times
slower. On a Mac the terminal it runs in needs Accessibility and Screen Recording, and the run takes the pointer and the
keyboard for about three minutes, in its own windows alone: leave the computer be until it says it is done. Write the
date, the machine, the system and its display into the table above.
