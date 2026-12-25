# Eris's first sound, by hand

What a person checks on a Mac for #1271 (ADR 0611). The automated tests drive recorded words and
a scripted brain; a real recogniser, a real brain and real voices are only here. Settings › Eris
voice › Response time shows each turn's times, and where the time to her answer went.

## Before

- A desk signed in to endue AI with endue AI's voice on, the desk's language Korean, then English.
- Ask a few lines once first, so her acks are kept on this computer (they are made in the background).

## Checklist

| # | Do | Expect |
| --- | --- | --- |
| 1 | Say "오늘 일정 알려줘" and stop | Her first sound (an ack or the answer) comes within about a second; Response time shows it |
| 2 | Ask something the brain takes long on ("이번 주 메일 중에 답장 안 한 거 정리해 줘") | A short ack ("네, 볼게요") comes first, then the answer; two acks in a row are never the same |
| 3 | Ask for a long answer ("오늘 할 일 다 읽어 줘") | She starts speaking while the card still fills, sentence by sentence, the soul text following her voice |
| 4 | Say "메일 쓰고 그리고", pause a second, then "보내줘" | One line: she answers "메일 쓰고 그리고 보내줘", not "메일 쓰고 그리고" |
| 5 | Dictate a line of half a minute or more | It is heard whole; nothing is cut at 15 s |
| 6 | Say "화면 찍어" with Listening on | The command runs with no ack |
| 7 | Say "잠깐" while she streams an answer (endue AI's voice) | She stops; nothing more of that answer is said |
| 8 | Turn endue AI's voice off and repeat 1 and 3 | No voice speaks: her answer is soul text only (ADR 0827), and Response time keeps no new time |
| 9 | Ask something a brain answers in one sentence and then goes on working on ("내일 날씨 알려주고 일정에 메모해 줘") | She says the sentence soon after it is written, before the card stops working |
| 10 | Slow the network (Network Link Conditioner, "Very Bad Network") and repeat 1 | Her first sentence shows as soul text about 1.2 s after she would speak, and she still says it when the audio comes; Response time keeps the time of her voice |
| 11 | Say ten short lines, one at a time, each answered before the next | Response time › Final words reads "Changed the line in N of 10" (ADR 0878); N is how many lines the recogniser's final words changed |

## Write down

For 1 to 3, the times Response time shows (last and median), for 2 how long the ack took, and the
parts "Where the time went" shows: the pause, the final words, the commands, the brain, the first
sentence and the voice. For 11, N and the language.
