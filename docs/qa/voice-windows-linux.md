# Eris's voice on Windows and Linux

What a person checks by hand on Windows and on Linux for #1126 (ADR 0492) and #1181 (ADR 0546),
and how to measure the recogniser's word errors from recorded audio. The automated tests run the
pure parts on every platform; nothing here can run without a microphone, a speaker and a desktop
session.

## Before

- A release build (`release-dry-run`) or a package from `node scripts/cef-package.mjs`: it carries
  `eris-hearing` (`eris-hearing.exe` on Windows) beside the desk's executable, built from the pinned
  whisper.cpp by `scripts/eris-hearing/build.mjs`. A development build needs it there by hand:
  `node scripts/eris-hearing/build.mjs <folder of endue-desk>`.
- The model, which the desk downloads after the yes: `ggml-small-q5_1.bin`, 190,085,487 bytes,
  SHA-256 `ae85e4a935d7a567bd102fe55afc16bb595bdb618e11b2fc7591bc08120411bb`
  (`crates/desk-voice/src/hearing.json`), into the data folder's `eris-hearing/<revision>/`.
  To start over, quit the desk and delete the data folder's `eris-hearing/`.
- Linux: PipeWire (`wpctl`) or PulseAudio (`pactl`), `espeak-ng`, GNOME or KDE.

## Measure the word errors

Record ten or more lines each in Korean and English, one WAV (16-bit mono, any rate) and one `.txt`
with what was said per line, in `<folder>/ko/` and `<folder>/en/`. Then:

```bash
DESK_TEST_HEARING_HELPER=<eris-hearing> DESK_TEST_HEARING_MODEL=<ggml-small-q5_1.bin> \
DESK_TEST_HEARING_AUDIO=<folder> \
cargo test -p desk-sys --features speech --test speech_local -- --ignored --nocapture
```

It prints each line's errors and the WER per language. Write both into ADR 0492's table.

## Checklist

Each row on Windows 11 and on a Linux desktop (Ubuntu with GNOME on Wayland, and one KDE or X11 desk).

| # | Do | Expect |
| --- | --- | --- |
| 1 | Before the model is in place, click to talk | Before the microphone, a question in the desk's language: Whisper small, 190 MB from Hugging Face, the audio stays on this computer; nothing is downloaded yet (watch the network) |
| 1a | Close the question with Escape, then quit and start the desk, and click to talk | Eris says she cannot turn speech into words here; after the new start the question comes again |
| 1b | Answer **Don't download**, quit, start, click to talk and turn Listening on | No question again; Eris says she cannot turn speech into words here |
| 1c | Settings › General › Eris hearing: **Download** | The row says it is downloading and how much has come (`45 MB of 190 MB`), then that it is ready |
| 1d | With a fresh data folder, answer **Download** in the question | The dialog shows how much has come and closes when the model is here; she then listens |
| 1e | During a download, **Hide**, then quit the desk | No `curl` is left (Task Manager, `ps`); Settings offers Download again after the next start |
| 1f | Unplug the network during a download | The row and the dialog say the download failed; Retry download goes on once it is back |
| 1g | Settings: **Remove** | The row says not downloaded; `eris-hearing/<revision>/` is gone; a click to talk asks nothing and hears no words |
| 1h | The installed package: Windows `%LOCALAPPDATA%\endue Desk\`, Linux `/usr/lib/endue-desk/` | `eris-hearing.exe` (signed on a signed build) or `eris-hearing` beside `endue-desk`, and `licenses/eris-hearing.txt`; `eris-hearing --help` runs with no DLL or library missing |
| 1i | Signed in to endue with the cloud voice on (#1161) | The same question; once the model is here, spoken turns work as in rows 2 and 3 |
| 2 | With the model and the yes in place, click to talk, say "오늘 일정 알려 줘" | The words appear while you speak, then the final line; Eris answers it |
| 3 | The same in English | As 2 |
| 4 | While she listens, unplug the network | Recognition goes on: no audio leaves the computer |
| 5 | Stop a capture mid-line | No `eris-hearing` process is left (Task Manager, `ps`) |
| 6 | Let her say a reply aloud in Korean and in English | The system's voice speaks it (Windows: a Korean voice when one is installed; Linux: espeak-ng) |
| 7 | Interrupt her reply | The voice stops at once |
| 8 | Hands-free: say "louder", "quieter", "sound off" | The volume goes up and down by 10 and mutes; the system's own volume shows it |
| 9 | Say "dark mode on", then "dark mode off" | Windows: apps and the taskbar turn dark and back; GNOME: the appearance turns dark and back |
| 10 | Say "lock screen" | The session locks; signing in comes back to the desk |
| 11 | Say "take a screenshot" | Linux: a picture on the clipboard (GNOME, KDE); Windows: Eris says to press Windows+Shift+S |
| 12 | Say "restart" | It waits for the spoken number; cancel |
| 13 | Hands-free: say "scroll down" before computer use lands on the platform | Eris takes the line and says she cannot operate other apps here yet |
| 14 | Linux without `wpctl` and `pactl` (or KDE without `gsettings`) | "louder" or "dark mode" goes to Eris, who says where to do it |
