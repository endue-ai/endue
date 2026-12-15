# Cutting in over Eris, by hand

What a person checks on a Mac for #1270 (ADR 0610), #1478 (ADR 0757) and #1484 (ADR 0759). The
automated tests play recorded voices through synthesized rooms; real speakers, rooms, microphones and
Bluetooth delays are only here.

## Before

- A desk signed in to endue AI with endue AI's voice on (Settings › Eris voice), the desk's language
  Korean, then English. Then 9 to 9c again with endue AI's voice off: the local voice (downloaded)
  and the Mac's system voice play through the desk too (ADR 0759).
- The built-in speakers and microphone first, then wired headphones, then Bluetooth headphones.

## Checklist

| # | Do | Expect |
| --- | --- | --- |
| 1 | Ask something with a long answer ("오늘 일정 다 읽어 줘") and say nothing | She speaks to the end; her own voice never stops her, and the microphone indicator is on while she speaks |
| 2 | While she speaks, say "잠깐" | She stops within a blink, and listens without asking for the microphone |
| 3 | While she speaks, say "아니, 내일 일정" | She stops and answers "내일 일정"; "아니" is not part of what she answers |
| 4 | While she speaks, say "멈춰" and nothing else | She stops and says nothing more |
| 5 | Say "wait", "no" and "stop" over her in English | As in 2 to 4 |
| 6 | While she speaks, say only that you listen ("응", "음, 그래서", "yeah") | She keeps speaking |
| 6a | While she speaks, just ask something else ("오늘 날씨 알려 줘", no "잠깐") | She stops within a second of the second word and answers "오늘 날씨 알려 줘", every word of it (ADR 0757) |
| 6b | While she speaks, read her own sentence aloud with her, softly | She keeps speaking |
| 7 | Play music at a normal level from another app while she speaks | She keeps speaking |
| 8 | Play a talk show from another app (a TV across the room) while she speaks | She keeps speaking, even when the show says "stop" or "no" |
| 9 | Turn endue AI's voice off, with the local voice on, and ask again; say "잠깐" over her | She stops as in 2: the local voice plays through the desk (ADR 0759) |
| 9a | As 9, the first time after the desk starts | Her first sound comes within about a second of the end of your line, as before |
| 9b | Turn the local voice off too (the system voice speaks) and say "잠깐" over her | She stops as in 2; a long first sentence starts a little later than before |
| 9c | Switch the desk to Japanese (the system voice) and say "待って" over her | She stops as in 2 |
| 10 | Repeat 2 and 7 with Bluetooth headphones | Write down whether it works: a delay past about half a second defeats the canceller |

## Write down

For 2 to 5, how long from the end of the word to silence (a phone's screen recording with sound is
enough). For 7 and 8, whether she ever stopped. Put the numbers in ADR 0610's More Information.

## While she works, go on, say again (#1309, ADR 0612)

With Listening on (Hey Eris), the desk's language Korean, then English.

| # | Do | Expect |
| --- | --- | --- |
| 11 | Ask for a long computer task ("Safari에서 날씨 찾아서 메모에 적어 줘") and, while she works, say "잠깐" | Within a blink the task stops; she says what she stopped |
| 12 | As 11, but say "잠깐, 메일 먼저 열어 줘" | The task stops and she opens Mail; she does not talk over you |
| 13 | Type a long task, then say "잠깐" while it runs | It stops; with Listening off, nothing listens (no microphone indicator) |
| 14 | While she works, have someone across the room say "아니" | She keeps working |
| 15 | Cut in over a long answer with "잠깐", then say "계속해" | She goes on from the sentence she was in |
| 16 | After any answer, say "다시 말해" | She says her last answer again, whole |
| 17 | Say "전부 멈춰", then "계속해" | Everything goes on again (not her answer) |
| 18 | While she asks to send something, say only "잠깐" | Nothing is sent; she asks again later |
| 19 | Play music from another app at a fixed volume; while it plays, ask her something long and cut in | The music's loudness never changes (measure with a sound meter app near the speaker before and while she listens) |

