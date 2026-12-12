# Eris's first sound, by hand

What a person checks on a Mac for #1271 (ADR 0611). The automated tests drive recorded words and
a scripted brain; a real recogniser, a real brain and real voices are only here. Settings › Eris
voice › Response time shows each turn's times.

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
| 8 | Turn endue AI's voice off and repeat 1 and 3 | The desk's own voice speaks; Response time marks the times as about |

## Write down

For 1 to 3, the times Response time shows (last and median), and for 2 how long the ack took.
