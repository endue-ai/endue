---
status: accepted
date: 2026-11-29
decision-makers: Team endue
---

# A live reading has a source or a reason, and is taken only while it shows

Builds on ADR 0013 (injected clocks), ADR 0250 (catalogs) and ADR 0260 (`*` says what may be asked for).

## Context and Problem Statement

Local models shows what a loaded model takes while it answers, whoever asked it. Some of that only the
model's server knows, some only the OS, and some neither says. Reading it means status requests and
programs, every second.

## Decision Drivers

* A number on screen is one that something said, and the person can see what and when
* An answer another app asked for counts as much as one asked for here
* Nothing runs when nothing shows, and nothing is kept on disk

## Considered Options

* Work readings out from this window's own answers
* A bridge method, or a helper with more rights, that reads the computer
* Readers of the servers' own answers and of the OS's own programs, in the plugin

## Decision Outcome

Chosen option: "readers in the plugin". The first sees only its own answers; the second adds a
permission for what an ordinary program is told already.

* **A reading** is `{ value, unit, source, at }` or `{ missing: reason }`, the reason an id of the
  catalog. A field that is absent, malformed or cut short is missing, never 0. Power and heat are
  left out instead. `endue.local-models.status` answers the same sources in words.
* **Servers.** llama.cpp: `/slots` and `/metrics`, and `/props` when no slot says its context size.
  Speed is what the slots' counters rose by between two samples, else the averages of `/metrics`; an
  average of 0 while something is answered is no reading. Its totals are printed to six digits, so
  their difference is not used. Ollama: `/api/ps` (memory and context size). Any other: `/v1/models`.
* **The process** is the pid the plugin was given for an engine it started, else what `lsof` lists on
  the server's port, looked up again after 10 seconds or once it ends. `lsof` lists only this
  person's processes, so nothing listed for a server that answers is another person's. Ollama's
  listener does not hold the model, so its memory is named as the server process's.
* **macOS programs**, by full path and one shot each: `/bin/ps`, `/usr/sbin/lsof`, `/usr/sbin/sysctl`
  (pressure level, swap, and free + purgeable + external pages; `kern.memorystatus_level` is a number
  from 0 to 100, not an amount, so it is not read), `/usr/sbin/ioreg` (the busiest GPU) and
  `/usr/bin/pmset`. Elsewhere only `nvidia-smi`, by name.
* **Asking.** No sample asks for a program. The five come under the manifest's `*`, so until they are
  allowed their readings say so, and only a press of Allow readings asks, for all five at once.
* **Sampling.** One sampler a page, told its surface. While a model is loaded and the page is in
  sight, a sample starts every `endue.local-models.sample` seconds, or every 5 for a `dock` with
  nothing answering. A slow one delays the next. Otherwise there is no timer, program or request,
  except that `status` takes one sample when an agent asks and the last is older than the pace.
* **The ring** keeps each model's last ten minutes in the page's memory, and closing frees it.
* **Motion that shows live data is the data's**, as a chart's colours are: a number easing to its new
  value, a line growing. The screen check's "only the star moves on its own" is about decoration.

### Consequences

* Good, because every screen and agent that reads these gets the same numbers and sources.
* Good, because fixtures and made-up servers test it without a model, a GPU or a battery.
* Bad, because reading `/metrics` starts its averages again, for any other program that reads them.
* Bad, because a task that starts and ends between two samples is not all counted in the speed.
* Bad, because on macOS the OS readings wait for one press, and Ollama says no speed or context use.
* Bad, because two pages in sight each take their own samples.

## More Information

[Issue #858](https://github.com/endue-ai/endue/issues/858), part of
[#857](https://github.com/endue-ai/endue/issues/857); `plugins/local-models/ui/live/`.
