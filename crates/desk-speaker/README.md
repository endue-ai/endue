# desk-speaker

Whose voice a line is, on this computer (ADR 0613). A speaker model turns the speech of a line
into an embedding that lines of one voice share; two lines' similarity is the cosine of theirs.
The model is 3D-Speaker's ERes2Net base (Apache-2.0, 200,000 speakers), ONNX, run on the CPU in
pure Rust by `tract-onnx`. Nothing leaves the computer and no audio is kept.

desk-voice downloads the model only after the person says yes in Settings, pinned by its SHA-256,
into the desk's data folder (`eris-speaker`); this crate only reads it there.

## Public API

- `Speaker::open(path)`, `Speaker::print(samples, least_ms)`: the unit embedding of the speech in
  16 kHz LINEAR16 (quiet around it trimmed), `Error::Short` with too little speech.
- `voice(prints)`: the unit mean of a voice's sayings; `score(a, b)`: their cosine.
- `THRESHOLD`, `LEARN_MS`, `CHECK_MS`, `MAX_MS`: what the voice check holds to.
- `Installed::here()`: the model the person said yes to, loaded once per version; with the feature
  `core` it is desk-core's `SpeakerModel` for `audio.speaker.*`.
- `Fbank`: Kaldi's 80-band log mel filterbank as the model was trained on it.

## Testing

```bash
cargo test -p desk-speaker
# On recorded voices, with the model file and a set laid out as examples/measure says:
DESK_SPEAKER_MODEL=model.onnx DESK_SPEAKER_SET=set cargo test -p desk-speaker --release --test model
cargo run -p desk-speaker --release --example measure -- model.onnx set
```
