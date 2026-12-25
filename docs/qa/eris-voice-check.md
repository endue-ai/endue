# Eris's voice check, by hand

What a person checks on a Mac for #1284 (ADR 0613). The automated tests use a fake speaker model,
recorded public voices and synthetic ones; the person's own voice, a real room and a real
microphone are only here. The numbers go into ADR 0613's Measurements.

## Before

- A desk with Listening on, the desk's language Korean, and an agent that can ask for a tier 3 act
  (for example Codex asked to send a mail draft), so Eris asks with a number on the screen.
- A second person, or a recording of another voice played from a phone, for the other-voice rows.
- A noisy room for rows 9 and 10: music or a TV at a normal level, two metres away.

## Checklist

| # | Do | Expect |
| --- | --- | --- |
| 1 | Settings › Eris › Privacy › Voice check | The group says what the model is, 40 MB, from the sherpa-onnx release on GitHub, and offers Download; nothing was downloaded before |
| 2 | Download, then Stop, then Download again | The amount grows, Stop ends it, the second Download finishes; the status says Off |
| 3 | Learn my voice | Three notices, one at a time, each with a line to read; after the third, "I know your voice now"; the status says On, learned from 3 sayings |
| 4 | Settings › What Eris keeps | Your voice is listed with 3 sayings; Erase there turns the check off |
| 5 | Learn again; let Eris ask a tier 3 question; say the number on the screen in your voice | It goes ahead |
| 6 | Say it again on the next question as a longer line ("38번으로 해") | It goes ahead |
| 7 | Have the other voice say the number | She says she couldn't confirm your voice and asks for the number typed; typing it goes ahead |
| 8 | Twenty questions in a quiet room, the number said in your voice each time | Write down how many went ahead (false rejects) |
| 9 | Twenty questions in the noisy room, your voice | Write down how many went ahead |
| 10 | Twenty questions, the other voice (quiet and noisy, ten each) | Write down how many went ahead (false accepts) |
| 11 | Say "아니" to a tier 3 question | Taken at once, without a check |
| 12 | Forget my voice, then say the number | It goes ahead unchecked; the status says Off |
| 13 | Learn again, then Remove model | The voice is forgotten with it; the status asks for Download |

## Write down

For 8 to 10, the counts out of twenty and the room, and whether the number was said alone or in a
longer line. If more than two of twenty in a quiet room are refused in your own voice, or any other
voice goes ahead, note the scores (Console: `audio.speaker.check` answers with `score`).
