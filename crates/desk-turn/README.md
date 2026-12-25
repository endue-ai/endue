# desk-turn

When the person's line has ended, from how it was said (ADR 0880). Pipecat's Smart Turn v3.2 hears
the last eight seconds of a line as Whisper's 80-band log mel features and says how likely the
turn is complete; Eris waits less after a line it hears as complete and more after one it hears
as unfinished. The model is ONNX, run on the CPU in pure Rust by `tract-onnx` (the unquantised
file: tract runs the int8 one wrong). Nothing leaves the computer and no audio is kept.

desk-voice downloads the model on its own unless the person turned it off or removed it in
Settings (ADR 0882), pinned to its Hub commit and SHA-256, into the desk's data folder
(`eris-turn`); this crate checks the hash again before it loads the file. Licences: `NOTICE` (BSD-2-Clause, Daily; MIT, OpenAI).

## Public API

- `Turn::open(path)`, `Turn::ended(samples)`: how likely a 16 kHz LINEAR16 line is complete, 0 to 1.
- `Mel`: Whisper's features as Hugging Face's `WhisperFeatureExtractor` computes them.
- `Installed::here()`: the model in use, checked against `pinned()`, loaded once
  per version; with the feature `core` it is desk-core's `TurnModel` for `audio.turn.check`.
- `NOTICE`: the licences in full, as Settings shows them.

## Testing

```bash
cargo test -p desk-turn
# With the model file: how it hears lines, and how long it takes.
DESK_TURN_MODEL=smart-turn-v3.2-gpu.onnx cargo test -p desk-turn --release --test model
```
