---
status: accepted
date: 2026-12-12
decision-makers: Team endue
---

# Inside draws a model from its file's tensor table, and moves only with token timing

Builds on ADR 0413 (live readings), ADR 0164 (no frames at rest) and ADR 0013 (injected time).

## Context and Problem Statement

Local models lists files and servers, but a model stays a name and a size. People want to see what a
model is made of and what it is doing while it answers. A picture of "the model thinking" would be easy
to draw and would mean nothing. What can the window show that is true, and how does it stay cheap?

## Decision Drivers

* Every shape and number comes from something read: the file, or what a server states
* Motion follows real token timing, never a loop that runs for its own sake
* A 96-block model costs the same draw calls as a 4-block one; nothing draws when nothing changes
* It works without a GPU, by keyboard, at 360 px, and in six languages

## Considered Options

* Draw activations: per-layer values as the model runs
* A fixed illustration of a transformer, with the model's name on it
* The file's own structure as data, with token timing as the only motion

## Decision Outcome

Chosen option: "the file's own structure". Activations need a server that exposes them, and none of
the servers the app talks to does; an illustration would say the same thing of every model.

* **The scene is data.** The header and the tensor table are read with ranged `fs.read` calls (the
  header reader's 1 MB cursor, none starting in the tensor data). Each tensor goes to a part by its name:
  the embedding, each block's attention, feed-forward and norms, the output, and Other for the rest, so
  the parts' tensors and bytes add up to the file's. Sizes are on a log scale of bytes; colour is the
  chart token of the type most of a part is stored in. A split file is read part by part.
* **A model without a file** (a server's model that this computer cannot read) is drawn from what the
  server states: Ollama's `model_info`, an OpenAI-compatible server's `n_vocab` and `n_embd`. A part
  with every fact stated is drawn; any other is an outline marked "Not stated by this server", with no
  size.
* **Motion is token timing.** An answer this window streams is a pulse per token climbing the stack
  below 30 tokens a second, and a flow whose brightness follows the speed above it. Answers other apps
  ask for come from llama.cpp's slot counter in the live readings, spread over the time between samples.
  The context ring fills with the tokens used. With the setting `endue.local-models.inside-candidates`
  on, answers ask for token probabilities and the five likeliest tokens of each step stand at the output.
* **Drawing.** WebGPU where the page has it, else WebGL2, else a flat SVG diagram with the same parts
  and cards. Each kind of part is one instanced draw. Frames run only while something moves or within a
  second of input, none while the page is out of sight, and one draw per change under reduced motion.
* **The caption** under the view says it in every mode: structure and sizes are read from the file,
  motion follows token timing, and this does not show the model's activations.

### Consequences

* Good, because what is drawn can be checked against the file, and two models differ where they differ.
* Good, because the cost of a frame does not grow with the model, and an idle window draws nothing.
* Bad, because the motion says how fast tokens come, not what the model computes; the caption says so.
* Bad, because the frame time of the GPU modes on a real Mac is not measured here; it is checked by hand
  before this is called done, and no millisecond budget is set without that measurement.
