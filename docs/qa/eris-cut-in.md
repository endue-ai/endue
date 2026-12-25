# Cutting in over Eris, by hand

What a person checks on a Mac for #1270 (ADR 0610), #1478 (ADR 0757), #1484 (ADR 0759), whose
voice cuts in (ADR 0879) and a held voice and a lone stop (ADR 0886). The automated tests play recorded voices through synthesized rooms; real
speakers, rooms, microphones and Bluetooth delays are only here.

## Before

- A desk signed in to endue AI with endue AI's voice on (Settings › Eris), the desk's language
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
| 8a | Learn your voice (Settings › Eris › Privacy › Voice check), then play a talk show from a speaker a metre from the Mac while she speaks, loud enough to cut her today | She keeps speaking, also when the show says "stop" or "잠깐, 그거 말고" for over a second (ADR 0879) |
| 8b | As 8a, and say "잠깐, 그거 말고 내일 일정" yourself over her, then only "잠깐" | Both stop her, the first within about a second and a half, the second as in 2 |
| 9 | Turn endue AI's voice off, with the local voice on, and ask again; say "잠깐" over her | She stops as in 2: the local voice plays through the desk (ADR 0759) |
| 9a | As 9, the first time after the desk starts | Her first sound comes within about a second of the end of your line, as before |
| 9b | Turn the local voice off too (the system voice speaks) and say "잠깐" over her | She stops as in 2; a long first sentence starts a little later than before |
| 9c | Switch the desk to Japanese (the system voice) and say "待って" over her | She stops as in 2 |
| 10 | Repeat 2 and 7 with Bluetooth headphones | Write down whether it works: a delay past about half a second defeats the canceller |

## Write down

For 2 to 5, how long from the end of the word to silence (a phone's screen recording with sound is
enough). For 7 and 8, whether she ever stopped. Put the numbers in ADR 0610's More Information.
For 8a and 8b, the `cutVoiceScore` of each check in the desk's log (channel `audio`), into ADR
0879's More Information: they set how far under the threshold another's voice must score.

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

## Her own voice is never a line to her (ADR 0853)

With Listening on, the desk's language Korean, the speakers loud enough to hear across the room.

| # | Do | Expect |
| --- | --- | --- |
| 20 | Ask something whose answer runs several sentences ("로컬 Codex 작업 어디까지 했어?") and say nothing | She speaks to the end; no "들은 말" of her own words ("하고 있어요") appears under her |
| 21 | Ask "뭐 할 수 있어?" while a task of hers runs | She says what she can do; no new task or aside starts with her words |
| 22 | With kept listening on (a long press on her), ask anything and stay silent after her answer | Her ear opens again and hears nothing; her last words are not answered |
| 23 | As 20, and say "내일 일정 알려 줘" over her | She stops and answers "내일 일정 알려 줘", as in 6a |
| 24 | As 22, and speak half a second after she ends | What you said is answered; write down if its first word was lost |
| 25 | As 22, and answer right as she ends ("응, 메일 확인해 줘"), with the built-in speakers and then Bluetooth headphones | Every word is answered, "응" too, and none of her last words come before it (ADR 0877); write down a lost first word or a word of hers |

With Listening on, as 20; read the desk's log with `desk log` (channel `audio`, level debug).

| # | Do | Expect |
| --- | --- | --- |
| 26 | Over her answer, hum or say "음…" for about a second, then ask "내일 일정 알려 줘" | She stops about half a second into your voice, before any word shows, and answers the whole question; the log has "cut-in: cut her (voice held)" with counts only |
| 27 | Over her answer, cough twice, type on the keyboard near the microphone, and say a short "응" | She speaks to the end; the log has no "cut her" line |
| 28 | Ask for a task that takes a while ("다운로드 폴더 정리해 줘"), and while it runs say only "그만", then again with "취소해 주세요" and "됐어" | Everything stops, as "다 멈춰" does, and she says what stopped |
| 29 | As 28, and say "그만하고 메일 확인해 줘" | It is a request: she checks the mail; nothing stops |
