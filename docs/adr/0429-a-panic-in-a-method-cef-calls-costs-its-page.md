---
status: accepted
date: 2026-12-01
decision-makers: Team endue
---

Part of the Rust hardening (#911, #915). Keeps ADR 0201, 0205 and 0216.

# A panic in a method CEF calls costs its page

## Context and Problem Statement

The shell gives CEF its handlers through the binding's `wrap_*!` macros: 52 blocks with 146 methods,
in 24 files. CEF calls the methods across the C boundary. The binding (cef 156.4.0) does not catch a
panic, and one that reaches an `extern "C"` boundary ends the process. So a bug in what one page's
paint, input or request does closes every window, with whatever was unsaved in them. A page whose
renderer dies costs its own window only (#44).

What should a panic in one of these methods cost, and what does CEF get for an answer?

## Decision Drivers

* A panic for one page costs no other page, and not the desk
* What the desk refuses, it still refuses after a panic
* No method can be left out, now or later, without a check that says so
* A crash report is written as before
* What a panic left half-changed is not used again
* A bug that keeps coming back ends the process, as it does today, and does not go round for ever
* A call that does not panic costs nothing a frame can see

## Considered Options

* A macro around each whole `wrap_*!` block, with a table of what each method answers
* A call to a guard in each of the 146 bodies, and a check that finds one without it
* One guard that answers each type's default value (`0`, no handler)
* Leave it: a panic ends the process, and the next start restores the session

## Decision Outcome

Chosen option: "a macro around each whole block, with a table". A body wrapped by hand can be
forgotten, and so can its answer. In the macro, every method of a block is in the guard, and one
that answers a value does not compile until the table says what. A test reads the shell's sources
and fails for a block that is not in the macro.

The default value is not safe. The headers of CEF 156.0.26 say that `0` lets a popup open
(`on_before_popup`), a navigation go ahead (`on_before_browse`) and the default file dialog show
(`on_file_dialog`). Without a dialog, JavaScript dialog or context menu handler, CEF uses its own.

* **The guard** (`contained.rs`). `contained! { wrap_x: … }` takes a block as the binding does, and
  puts each body in `catch_unwind`. The body gets its arguments as before, and the answer after a
  panic can still use them. The crash report is written by then, since its hook runs first
  (`desk_crash::install_hook`). The release profile keeps unwinding panics, which the guard needs.
* **The answers** (`contained/answers.rs`). Which answer a method gives is its name's, in one table:
  * A method that decides what a page may do refuses: a popup, a navigation, a link opened in
    another place, a drag over the page, a request, a file dialog, media access, a permission
    prompt, a JavaScript dialog and leaving a page with unsaved changes (where refusing is leaving
    without a question, as the desk does elsewhere). A callback object it was given is ended as the
    desk ends it elsewhere (`web_refusals.rs`). A permission prompt is denied, also one the desk
    otherwise leaves to CEF.
  * A scheme's `create` answers the refused reply (403), as no handler means the default handling.
    If `open`, `response_headers`, `read` or `skip` panics, the request fails, so that no page loads
    without its CSP and its sandbox.
  * The context menu is emptied, and one about to be shown is cancelled. `view_rect`, which must
    give a rectangle, gives 1×1. The cursor and the hover title count as handled, as the compositor
    draws both. Everything else says "not handled" or "not changed".
  * Two kinds have no safe answer, so the process ends. The first is every other method that hands
    CEF a handler: the headers do not say what CEF does without a request, life span, permission or
    render handler. The second is `on_before_command_line_processing`, `on_register_custom_schemes`
    and `on_context_initialized`. After a panic there, the desk could go on without its sandbox's
    switches or its schemes.
* **Its page fails, by its browser.** Whose a call is comes from the browser among its arguments, or
  from a field its block names (`Owner`). The failure is that browser's and not its surface's
  name's: a surface's old browser may still be closing when the new one is there. Until the browser
  has closed, its methods give the answers above and do not run their bodies. Four kinds still run:
  `do_close`, `on_after_created`, `on_before_close`, which clean up or make the browser known to
  what closes it, and the methods that hand CEF a handler, whose own methods are in the guard too.
* **Its browser closes** (`web_host/failed.rs`), in a task on CEF's UI thread. The method that
  panicked may hold a lock of the host's, and may be on any of CEF's threads. What comes next is
  what comes when the page is lost in another way:

  | What the browser shows | What comes next |
  | --- | --- |
  | An app's surface in the scene | The path of a dead renderer (#44). Its holder hears `SurfaceDied` (`crashed`, with no exit code), and its next wake opens a new browser. A dead renderer's browser is kept, and this one is not. |
  | A window's own page | It opens anew, as one that stopped painting does (ADR 0201). |
  | A web view | It ends, and its app hears that (ADR 0216). |
  | An app in an OS window | It opens there again (ADR 0205). |
  | A browser its host does not have yet | It closes. A web view that had no other ends. |

  The desk's own page, the palette and the banner are none of the host's surfaces. The method gives
  its answer, and the page goes on. So does the desk where a call is for no page.

  If the browser has closed by then, the method that cleans up after it may be the one that
  panicked. Its cleanup is done here again. Each of these may be done twice.
* **What a failed surface loses.** What the host keeps for the page starts anew: the pacing of its
  frames (at the same pace), its drag, the text being composed, its popup, its last begin frame, and
  what watches it for a stall, a resize it has not painted and paints that were skipped. Its
  accessibility tree starts from a whole one with each new browser, as before. Its size, its scale,
  its counts and the numbers of its frames go on. The page is loaded again with its last
  `desk:state`, as after its renderer died. What it had only in memory is gone.
* **The process still ends** in three cases (`contained/guard.rs`):
  1. A panic in a method with no safe answer.
  2. A panic while the guard deals with one, also in the task that closes the page.
  3. The third panic of one method (its block and its name) within ten seconds, for any page. Both
     numbers are choices and not measurements. Nothing bounds a page that fails more slowly than
     that. For an app's surface, the runtime holds the window after the second death within a
     minute. Nothing holds the other kinds of page, which open again each time.

  In each case the desk says why in its log and on stderr, and waits up to 500 ms for its log (ADR
  0431). Then it calls `abort`, as a panic at the C boundary does.
* **Only in the browser process.** The guard is on once `ShellApp::browser` is made. Without it, as
  in the renderer's process, a panic ends the process it is in, as it does today.
* **For checks,** `compositor_panic { surface, method }` makes the next such call for a surface's
  browser panic. It is there in development builds only. The guard looks for it where it looks for
  failed pages, so it costs nothing while none is set.

### Consequences

* Good, because a bug in a page's paint, input or request costs that page and not the desk.
* Good, because a new method cannot be without the guard, and one that answers a value cannot be
  without an answer.
* Good, because what the desk refuses is refused after a panic, where CEF's default often is not.
* Bad, because the desk's own page goes on after a panic. What it left half-changed there may be
  used again. Closing it would cost every window.
* Bad, because what is shared between pages is used again too. The host's and the view's locks are
  taken whatever a panic left behind. A panic between two changes to the host's own lists can leave
  them apart. What names a page's browser is looked up again before anything is closed.
* Bad, because a browser that is closing says no more than its answers, for as long as that takes.
* Bad, because a page that failed is loaded again into the same bug. The third case above and the
  runtime's hold are what stops it.

### Confirmation

* `every_callback_goes_through_the_guard` reads the sources. It has a control text of its own, and
  fails if it finds 50 blocks or fewer.
* `a_callback_that_decides_refuses_after_a_panic` calls 18 methods through the binding's real C
  functions, with stand-ins for CEF's objects, and checks what CEF would read. The binding's caller
  side of `view_rect` drops what is written to its rectangle, so that one is called through its raw
  C pointer, as CEF does.
* `a_panic_costs_its_surface_and_nothing_else` runs in a process of its own, as the crash report's
  hook is for a whole process. One surface's paint panics: the process goes on, one report is
  written, that surface has failed, and another surface's paint is attached. It is skipped where
  there is no GPU.
* Others are for each kind of page, for the limits, for an old browser and a new one of one surface,
  and for a panic while a page is closed.
* With a stand-in for the guard that catches and skips nothing, the six tests of the guard fail.
  Three of them end at the C boundary, with "panic in a function that cannot unwind".
* Without its row in the table, a method that answers a value does not compile: without
  `on_tooltip`'s, the build fails at all three of its places.
* `e2e/specs/callback-panic.spec.ts` is the same on the CEF desk.

**What a call costs.** One call of a method through its C pointer, of a block that is contained and
of the same block that is not, with nothing failed and no fault set. It was measured on an Apple M4
Max in the release profile, in one process on one thread. The rule was written before the first run:
for each method seven runs of each side in turn, of 2,000,000 calls each, after one run of each side
that is thrown away. There is no limit to meet. The runs, in nanoseconds a call:

| Method | Not contained | Contained | Medians |
| --- | --- | --- | --- |
| `Task::execute` (no argument) | 1.7, 1.7, 1.8, 1.7, 1.8, 1.7, 1.8 | 2.6, 2.6, 2.6, 2.6, 2.6, 2.6, 2.6 | 1.7 and 2.6: 0.9 more |
| `DisplayHandler::on_title_change` (a browser, no title) | 2.6, 2.6, 2.6, 2.7, 2.7, 2.6, 2.6 | 4.7, 4.8, 4.8, 4.8, 4.8, 4.8, 4.3 | 2.6 and 4.8: 2.2 more |

The test build looks at one thread-local more than the desk. At 2.2 ns more a call, a hundred
thousand calls in a second would cost 0.22 ms of it. Each body only adds one to a counter. Nothing
was measured on a desk, and the test that made these numbers is not kept.

### What is not known

* Nothing here has run on a desk. The e2e spec has not run and `compositor_panic` has not been
  used, so no panic has been caught under the real CEF. The surface probe runs the guarded blocks
  with the real CEF and with the guard on, but nothing panics there. Its tests and
  `just perf-compositor` run it. The motion gate has not run, so what the guard costs a frame was
  not measured.
* The answers are what the headers say. What CEF itself then does was not looked at: not for a
  callback object that a body ended before it panicked, so that it is ended twice, and not for an
  empty or a 1×1 `view_rect`.
* Nothing tests a process without the guard, or `abort` itself. The tests put their own end in its
  place.
* An app's OS window answers `do_close` with `1`, as the desk lets go of the window itself, and with
  `0` after a panic. The header says that `0` sends the window the standard close notice. Nothing
  tried what comes of it.
* If CEF takes no task, the failed page stays open and shows its last picture, and the desk says so
  in its log. The header does not say when that is. A desk that is quitting is one guess, and the
  reason why the process does not end there.
* The code for Linux and Windows was only read.

### Accepted (2026-12-23)

Checked against `main` 64c98210: the decision is in the code.
`desktop/desk/shell/src/web_host/failed.rs` and `web_refusals.rs` cost a panicking callback its page,
and `e2e/specs/callback-panic.spec.ts` checks it in the app.

## Pros and Cons of the Options

### A call to a guard in each body

* Good, because it needs no macro, and the errors of the compiler stay where they were.
* Bad, because each of the 146 bodies has to name its method, its browser and its answer. A check of
  the sources can find a missing call and not a wrong one.

### Each type's default value

* Good, because it needs no table.
* Bad, because `0` or no handler lets through what the desk refuses.

### Leave it

* Good, because nothing half-changed is ever used again.
* Bad, because one page's bug closes every window, and what is unsaved in them is lost.
