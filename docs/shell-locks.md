# The shell's locks

Most locks of the desktop shell (`desktop/desk/shell/src`) are taken alone: the code takes one, reads or
changes what it guards, and lets it go before it calls what takes another. They are plain `Mutex`es, and
not here. This page lists the locks that are taken while another is held, and the order they are taken in.
Two threads that take two locks in opposite orders can each hold the one the other waits for, and then the
desk stops for good.

**A lock is taken only while every lock its thread holds has a lower rank.** Each lock of the table is a
`desk_handoff::Ranked`. A debug build panics where code breaks the rule, before it waits, and names the two
locks. A release build checks nothing. A lock that a panic poisoned is taken over.

`Taken under` names the locks it is taken under today. The rule allows every lock above it.

| Rank | Lock | File | Guards | Taken under |
| --- | --- | --- | --- | --- |
| 10 | `Dialog` | `dialog/save.rs` | one file dialog at a time, until the person answers it | none |
| 20 | `StopKey` | `computer.rs` | the key that stops an agent's computer use | none |
| 30 | `UpdateOffer` | `update.rs` | the version the tray offers to restart into | none |
| 40 | `PoppedOut` | `compositor_window/handed.rs` | the windows popped out once this session | none |
| 50 | `Raised` | `compositor_window/handed.rs` | the window out of the canvas raised last | none |
| 60 | `AppKeys` | `app_windows/keys.rs` | one app window's keymap and the keys the desk took | none |
| 70 | `Composed` | `compositor_window/composed.rs` | the compositor, the surfaces' pictures and what changed of them | none |
| 80 | `WebHost` | `web_host.rs` | the web host's surfaces, pages and web views, and the frame clock | `Composed` |
| 90 | `NativeHost` | `native_host.rs` | the native apps' surfaces and processes | `Composed` |
| 100 | `Relay` | `web_host/relay.rs` | the pages that messages go between, by surface | `Composed` |
| 110 | `View` | `web_host/view.rs` | one page's size, paints and counts | `Composed`, `WebHost` |
| 120 | `CopyWake` | `web_host/copy_wake.rs` | when the GPU last copied a paint | `WebHost` |
| 130 | `OpensOut` | `app_windows/switch.rs` | whether each app's windows open as OS windows | `PoppedOut` |
| 140 | `Manifests` | `app_windows/switch.rs` | the window settings read from each app's manifest | `PoppedOut`, `OpensOut` |
| 150 | `Keymap` | `app_windows/keys.rs` | the keymap the runtime reported | `AppKeys` |
| 160 | `KeyHanded` | `app_windows/keys.rs` | when an app window last handed the desk a key | `Raised`, `AppKeys` |
| 170 | `PumpCounts` | `pump.rs` | what the event loop did so far | `Composed` |
| 180 | `PumpSchedule` | `pump.rs` | when CEF's work is due | any: CEF asks for work from inside calls into it |
| 190 | `PumpLoop` | `pump.rs` | the event loop's wake-up | `Dialog` to `Raised`, `Composed` (a GPU device lost), and as `PumpSchedule` |
| 200 | `PumpThread` | `pump.rs` | the thread woken where no event loop runs | as `PumpLoop` |
| 210 | `Trace` | `frame_trace.rs` | the frame trace's file | `Composed`, `WebHost`, `View` |

`Composed` is never held across a call into CEF, whose paints take it, or a wait for the GPU, which the
render thread and every other surface would wait for too.

## Add a lock

1. Can the first lock be let go before the second is taken? Copy what is needed out of it. Both stay plain,
   and nothing goes here.
2. If not, each of the two that is plain becomes `Ranked<locks::Name, _>`. Its `Name` goes to
   `desktop/desk/shell/src/locks.rs` with a rank above the locks it is taken under and below those taken
   under it, and its row goes to the table. `locks_tests.rs` fails while the two differ.
