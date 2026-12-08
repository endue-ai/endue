---
status: accepted
date: 2026-12-08
decision-makers: Team endue
---

# Measure runs a model file the same way each time, and corrects the estimates

Builds on ADR 0413 (live readings), ADR 0078 and ADR 0394 (a call that waits for the person's yes).

## Context and Problem Statement

Whether a model file fits this computer comes from two formulas with fixed constants. Nothing remembers
what happened when a model was loaded, so one that "fits" and then swaps stays mislabelled. How does the
app know what a file takes here, and say something better of the files it has not tried?

## Decision Drivers

* Two records of one file can be compared: the same run, with what was different about the computer
* A run never leaves a model behind, nor a record of something that was not measured
* What could not be read is said not to be, never guessed

## Considered Options

* Better constants in the formulas
* Learn from every load and chat as it happens
* One run a person asks for, always the same

## Decision Outcome

Chosen option: "one run a person asks for". No constant fits every computer, and chats differ too much to
compare.

* **The run.** The file is loaded with its settings into a `llama-server` of its own, for this computer
  alone; one that is loaded is ejected first. Two prompts (`ui/measure/prompts.json`), one of them
  filling half the context, are sent three times each, with no prompt cache, temperature 0, seed 42 and
  128 tokens; `ignore_eos` keeps a short answer from being too short to time. A record holds the medians.
  Cold is a new process: the OS's own cache of the file is not emptied, which takes root.
* **The readings** are ADR 0413's, taken every half second: the server's highest resident memory, the
  lowest free memory, the highest pressure, power and heat. A reading that is missing is `null`.
* **One run at a time, and it ends.** Stop, an ejected model, a page that goes and a failure all unload
  the model and keep nothing. Critical memory pressure unloads it and keeps a `stopped` record, which is
  no fit and corrects nothing. The process of a page that could not end it is ended by the next page. A
  record is written once, after the model is unloaded and the file is found to be the one that was loaded.
* **The record** is one JSON file for each model file and load settings,
  `~/.endue/local-models/measurements/<header hash>-<settings hash>.json`, after
  `ui/measure/record.schema.json`. A file is the same by its size, its modified time and the SHA-256 of
  its header, so it may move. One that cannot be read here is left alone, and the next goes beside it.
* **The correction** is the median of measured over estimated memory, from three records on. It
  multiplies every estimate of a file that is not measured, the library's and Discover's, and they say so.
* **Asking.** On battery, while a model answers, and with a file that is likely too large, a dialog
  names the reason first. An agent reads `measurements`; its `measure` waits for the person's yes, and
  then for that dialog.

### Consequences

* Good, because "does it fit and how fast is it" has an answer that came from this computer.
* Good, because the correction needs no data from anywhere else.
* Bad, because a run takes minutes with a large context, and the model that was loaded is not loaded again.
* Bad, because a window out of sight that the desk puts to sleep ends its run.
* Bad, because the core waits 300 seconds for a command: an agent hears of a longer run from
  `measurements`.
* Bad, because only macOS says a process's memory here: elsewhere a record has speeds and no peak, and
  corrects nothing.
* Bad, because resident memory counts a mapped file's pages only once they are read, and not all that a
  GPU driver holds.

## More Information

[Issue #859](https://github.com/endue-ai/endue/issues/859), part of
[#857](https://github.com/endue-ai/endue/issues/857); `apps/local-models/ui/measure/`.
