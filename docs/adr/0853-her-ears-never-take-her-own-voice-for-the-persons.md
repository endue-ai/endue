---
status: accepted
date: 2026-12-19
decision-makers: Team endue
---

# Her ears never take her own voice for the person's

## Context and Problem Statement

On a Mac her voice came back as the person's line twice. Over her reply "…작업을 진행하고 있고, 아직
완료 결과는 나오지 않았어요." the cut-in ear (ADR 0610, ADR 0757) heard "하고 있어요", cut her and
answered it: the core compared the words with the sentence playing only, and "있어요" was not in it, so
one word of hers and one "of the person's own" made the two words that cut. And "이 컴퓨터에서 제가
할 수 있는 일이에요. 지금 할 수 있는 일: 듣고 말하기, 화면 보기…", her line about what she can do,
became the words of a line to her: a line she says outside a spoken turn did not count as her voice,
so the ear while she works (ADR 0612, ADR 0770) and the ear of a spoken turn heard it as the person.
The person must still be able to cut in over her.

## Decision Drivers

* Nothing she says, in any line, is ever a line to her
* The person still cuts her off with a cut-in word or a line of their own (ADR 0757)
* Real rooms leave some of her voice in the microphone, and the recogniser hears it its own way:
  late, spaced otherwise, with an ending changed
* No new contract

## Considered Options

* Open every ear of the desk with her voice taken out (`echo`)
* Ask the voice check (ADR 0613) whose voice a line is
* Count her words as hers more widely in the core, and count every line of hers as sounding in the
  runtime, whose ears without her voice taken out leave out what they hear meanwhile

## Decision Outcome

Chosen option: the third, because it closes both ways in, keeps the cut-in ear as it is, and needs
no new field: an `echo` ear of the runtime with words is also a cut-in ear, and the voice check needs
a learned voice.

* The core keeps the words of her latest lines (`Said`): a line still hears the one before it while
  it began less than four seconds ago, since sentences are lines and the recogniser's words for the
  end of one come after the next began.
* Two words of the person's own now means two of them, not one of theirs beside one of hers, and
  no fewer of theirs than of hers. In Korean, Japanese and Chinese a word is hers when it is in her
  words with their spaces taken out; in Korean also when a run of its syllables, two at least and
  half the word, is: "있어요" over her "않았어요".
* The runtime counts every line of hers through the desk's output as sounding, from its first piece
  until `audio.played` and 500 ms after (`sounding.ts`); a line the core never ends stops counting
  three seconds past its length. The ear while she works takes any such line as her voice, as it
  took her ack, and the ear of a spoken turn hears nothing while one sounds (`pastHer`): its words are
  those past what it heard by then. An ear she was cut on is an echo ear and hears on.

### Consequences

* Good, because "하고 있어요", "진행 하고 있고" and the last words of the sentence before no longer
  cut her, and her own lines are not heard as asides or as the start of the next line.
* Good, because "내일 일정 알려 줘" over her reply still stops her and is answered.
* Bad, because the person needs two words of their own: "날씨 알려줘" over her line about the
  weather now cuts her one word later, and a word that shares two syllables with hers counts as hers.
* Bad, because what the person says while a line of hers sounds outside a spoken turn, or in the
  first 500 ms after one, is not heard; such lines have no cut-in ear yet.
* Neutral: four seconds and 500 ms are estimates from the recogniser's habits, not measured in a
  room; check them on a Mac with `docs/qa/eris-cut-in.md`.

## More Information

Amends ADR 0757 (which words cut her) and ADR 0770 (what the ear while she works takes as a line).
Builds on ADR 0610 (her voice through the desk) and ADR 0612 (her ear while she works). Amended by
ADR 0877: where the desk takes her voice out of her turn ear, the ear hears again 150 ms after her
line instead of 500 ms, and leaves out the end of her line it begins with.
