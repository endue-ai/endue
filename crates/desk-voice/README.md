# desk-voice

The Mac desktop's local Qwen3-TTS voice, model cache, versioned choice, and system speech fallback.
Only the main runtime can use it. First-run audio ships in the onboarding app. Since ADR 0827 none of
Eris's lines on the desk use it: her voice is endue AI's alone, and Settings no longer offers it.

`Voice` downloads the official 0.6B CustomVoice release once the person has said yes, and looks for
newer ones after that (ADR 0457). `Player` streams an approved reply locally in the person's pick of `voices::VOICES`
(`Voice::pick`, Aiden by default, ADR 0618) and interrupts it when the turn ends.
It speaks the desk's six languages: the local voice where its helper has the language (Korean and
English), the system's voice in the others (ADR 0493). For a woman's preset (`voices::woman`) the
Mac's system voice keeps to a woman's too (ADR 0773).
The bundled helper reuses its mapped weights between turns and ends after three quiet minutes
(`player::IDLE`, about 1.3 GB let go). See ADR 0422 and ADR 0754.
`Player::start_piped` (with `with_pcm`) sends a line's samples to the desk instead of the device, so
the person can cut in over her (ADR 0759): the helper started with `--pipe` prints them as it makes
them, and the Mac's system voice renders the line to a WAV first.

Run `cargo test -p desk-voice`. With the official weights, set `ERIS_TEST_MODEL` and add
`-- --include-ignored` to verify the full offline installation. `just test-app-e2e --spec
e2e/specs/launch.spec.ts` runs the first greeting in a fresh offline home (`HF_HUB_OFFLINE=1`).

Build the helper with `node scripts/eris-voice/build.mjs <directory>`. Its private stdin takes
JSON lines with `text`, `lang` and `voice`. Use `eris-voice MODEL --render out.wav` to render one line.
To regenerate the shipped English script, run
`node scripts/eris-voice/record.mjs <eris-voice> <verified-model-directory>` (Aiden, seed 42, English
and Korean; ADR 0446).

`Voice::meaning` keeps the model her memory is searched by meaning with (ADR 0994): taken on its own as the
line-end model is, unless the person said no; `desk-meaning` reads it.

`Voice::hearing` is Eris's hearing where the system has no recogniser (Windows, Linux): whisper.cpp's
multilingual small model, asked for and downloaded as the voice is, and taken off the computer with
`Voice::remove`; `desk_sys::speech::local` reads it (ADR 0492, ADR 0546). The runtime asks for it
and Settings shows it off macOS; the release builds its helper, `eris-hearing`
(`scripts/eris-hearing/build.mjs`). Off macOS she speaks with the system's voice: System.Speech,
or `espeak-ng`/`spd-say`.
