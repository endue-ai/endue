---
status: accepted
date: 2026-12-25
decision-makers: Team endue
---

# A window with a program running goes into the drawer, and a terminal asks over its own pane

Builds on [ADR 0040](0040-one-window-manager-the-shells-windows-hold-the-apps.md) and
[ADR 0179](0179-an-app-put-away-for-the-session-keeps-hearing-its-work.md) (a closed window's app is put away for the
session, and what it started in the core goes on), [ADR 0803](0803-the-desk-tidies-on-a-word-and-makes-room-for-a-new-window.md)
(a passing notice is the desk's word on what it just did by itself) and
[ADR 0464](0464-the-desk-reads-its-own-processes.md) (`desk.processes`).

## Context and Problem Statement

Closing a terminal's window while a program ran in it asked, in the desk's talk line, "Terminal session zsh has a
running program", with "End the program and close" in front. Four things were wrong with that.

* The question stood among what the person and Eris say. A program in a terminal has nothing to do with that talk.
* The answer in front, the one Enter takes, ended the program.
* It was asked far too often. A shell that sends no prompt marks (a plain zsh) was taken to work from the first
  Enter typed into it, for ever: every close asked about a program that was long over.
* It did not do what it said. A closed window puts its app away for the session and what the app started goes on
  (ADR 0179), so "End the program and close" closed the window and left the program running in the core, to come
  back when the terminal was opened again. A terminal that came back that way had lost its desk buffers with the
  closed window, so its next close asked nothing at all.

How is a person not asked about a program in the talk line, never made to end one by a stray Enter, and told the
truth about what becomes of it?

## Decision Drivers

* The talk line is for what the person and Eris say
* Closing a window loses nothing, and says what it did
* A question is asked where the person works, and Enter keeps what runs
* A question is asked only when a program really runs

## Considered Options

* Put the window in the drawer with its programs running, say so in a passing notice, and ask about a single
  session over the terminal's own pane
* Keep the question in the talk line, with "Keep it open" in front and the program named
* Close the window and end its programs without a word
* A dialog of the desk's own over the window

## Decision Outcome

Chosen option: "put the window in the drawer, say so in a passing notice, and ask about a single session over the
terminal's own pane". It was the design picked of the two shown; the other, the question kept in the talk line with
its safe answer in front, is what stays where the first cannot apply.

* **A window that closes** (`packages/runtime/src/shell/close-running.ts`). A window of the desktop in front whose
  terminal runs a program is not asked about and not closed: it goes into the drawer under its title, with its
  programs running, and a passing notice says so for eight seconds: "'Terminal' is in the drawer. npm keeps
  running.", with Bring back (`desk.windows.bring-back`) and End (`desk.windows.end-away`). A window's last tab
  is the window. One tab of several leaves its window first, as a drag out of the strip does, and goes there as a
  window of its own, while the tabs beside it stay. `desk.windows.close` and `desk.windows.close-tab` answer
  `closed: false, away: true`, and `desk.windows.close-all` lists the windows that went there (`away`). Where Eris
  closes them by a plain line (ADR 0999), she says that they are in the drawer and run on.
* **End.** `desk.windows.end-away` closes a window from the drawer without it coming back into sight. What could
  be saved in it is asked about first, as any close asks; its programs are not, since the person just said they
  end. They end as a session closed in the terminal ends: the terminal hears each one's buffer closed, already
  decided, and hangs its program up. The command is the person's own, from the notice or the palette (where it
  ends the window that went to the drawer last with a program): an agent and an app are refused.
* **A session that closes or starts again in the terminal** (`apps/terminal/ui/notes.js`,
  `session-protection.js`). The person is asked over the terminal's own pane, shown first: "npm is running in zsh.
  End it and close?", with "Keep it running" in front, filled and holding the keys. Only End itself ends: Enter,
  Escape, and a question that went unanswered because its pane went or another line took its place all keep the
  program. `Mod+W` on such a session is handed to the terminal's question (`desk.buffers`). An agent's close is of
  what is said in the talk line, and is asked about there as before.
* **Whether a program runs** (`apps/terminal/ui/running.js`). A shell's prompt marks say so where it sends them.
  A shell that sends none is a guess from the Enter that sends a line, and the guess is checked against the desk's
  own list of its processes once the output has been quiet for 400 ms, and again while a program is found, after
  five seconds and then each time twice as long, up to a minute: with nothing under the shell it is at its prompt. A helper a prompt theme keeps beside the
  shell and a shell with nothing under it are no work. A close asks afresh. What was found is the name the desk is
  told (`desk.buffers.update { work }`), for the notice and the question.
* **A terminal that comes back** (`session-protection.js` `rejoin`). After its window was closed the desk let its
  buffers go; a session that still runs opens one anew, so that it is in the buffer list and its program is the
  desk's to put away again.
* **What is still asked in the talk line.** A window out in an OS window of its own, which has no drawer to go to,
  the desk as it quits, and an agent's close. There the program is named and the answer in front keeps it.

### Consequences

* Good: closing a window never ends a program and never asks; the notice says what happened and offers both ways on.
* Good: the question about a single session is where the person looks, and Enter is safe.
* Good: a shell at its prompt is not asked about, whatever was typed into it before.
* Neutral: a closed terminal window at its prompt still leaves its shell in the core for the session (ADR 0179);
  the terminal opened again comes back to it.
* Bad: with do-not-disturb on, the passing notice is not shown; the window is in the drawer all the same, where
  its badge counts it.
* Bad: the desk reads its processes with `ps` (ADR 0464), and a shell without prompt marks has it read while a
  program runs in it: once it is quiet, then after 5, 10, 20, 40 and every 60 seconds. A shell that marks its
  prompt asks for none.

## More Information

Unit: `packages/runtime/src/shell/close-running.test.ts`, `packages/runtime/src/policies/buffers-program.test.ts`,
`packages/runtime/src/arrange/away.test.ts`, `apps/terminal/tests/{running,shell-work,pane-question,rejoin}.test.ts`.
