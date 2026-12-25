/**
 * Acceptance tests of #1309 (JV-02c, ADR 0612): after the person cut in over her, "계속해" says
 * the rest of her answer from the sentence she was in, and "다시 말해" says her last answer whole;
 * neither asks the brain. Anything else in between uses up what "go on" would resume.
 */
import { describe, expect, test, vi } from "vitest";
import type { Bands } from "../bridge/types";
import { type Ear, type Speech, Talk } from "./talk";
import type { SpeechQueue } from "./talk-types";

const flush = () => new Promise((r) => setTimeout(r, 0));
const SILENT: Bands = [0, 0, 0, 0, 0, 0, 0, 0, 0];
const LOUD: Bands = [0.3, 0.4, 0.4, 0.5, 0.5, 0.4, 0.3, 0.2, 0.1];
const FIRST = "오늘은 일정이 세 개 있어요.";
const REST = "첫째는 열 시 회의예요. 둘째는 점심이에요.";
const FULL = `${FIRST} ${REST}`;

/** The person says `words`, loud from 100 to 500 ms after the ear opens. */
function person(words: string): Ear {
  let opened = -1;
  return {
    live: true,
    words: true,
    bands: (at) => {
      if (opened < 0) opened = at;
      return at - opened >= 100 && at - opened < 500 ? LOUD : SILENT;
    },
    interim: () => words,
    close: async () => words,
  };
}

/**
 * A desk where the person says `said` one line per ear, and her brain answers `FULL`; a voice that
 * streams says each sentence in the pieces `split` gives, as her voice says a long one.
 */
function desk(stream = false, split: (text: string) => string[] = (text) => [text]) {
  let now = 0;
  const said: string[] = [];
  const asked: string[] = [];
  const voiced: string[] = [];
  const cuts: ((heard: string) => void)[] = [];
  const ends: (() => void)[] = [];
  const speech = (): Speech => {
    const done = new Promise<void>((resolve) => ends.push(resolve));
    return { done, waitForEnd: true, stop: vi.fn(), onCut: (cut) => cuts.push(cut) };
  };
  const queue = (): SpeechQueue => {
    const begins: ((index: number, text: string, exact: boolean) => void)[] = [];
    const base = speech();
    let n = 0;
    return {
      ...base,
      push: (text) => {
        voiced.push(text);
        for (const piece of split(text)) {
          for (const begin of begins) begin(n, piece, true);
          n++;
        }
      },
      end: () => {},
      onBegin: (begin) => begins.push(begin),
    };
  };
  let answer: (text: string) => void = () => {};
  const talk = new Talk({
    lang: () => "ko",
    openEar: async () => person(said.shift() ?? ""),
    answer: (text, soFar) => {
      asked.push(text);
      if (stream) soFar?.(`${FIRST} 첫째는 열 시 회의예요. 둘째`);
      return new Promise((resolve) => {
        answer = (full) => resolve({ text: full });
      });
    },
    hearing: () => {},
    typeInstead: () => {},
    failed: () => {},
    line: () => now,
    voice: (text) => {
      voiced.push(text);
      return speech();
    },
    voiceQueue: stream ? () => queue() : undefined,
    setState: () => {},
    hush: vi.fn(),
    cutEar: async () => person("잠깐"),
  });
  const run = async (ms: number) => {
    for (const until = now + ms; now <= until; now += 50) {
      talk.update(now);
      await flush();
    }
  };
  /** The person says `line`; she hears it to its end. */
  const say = async (line: string) => {
    said.push(line);
    talk.toggle(now);
    await run(2500);
  };
  /** Everything she says ends now. */
  const hushed = () => {
    for (const end of ends.splice(0)) end();
  };
  const cut = () => {
    for (const listener of cuts.splice(0)) listener("잠깐");
  };
  return { talk, run, say, asked, voiced, answer: (t = FULL) => answer(t), cut, hushed };
}

describe("go on, and say that again", () => {
  test("go on resumes her cut answer from the sentence she was in", async () => {
    const t = desk();
    await t.say("오늘 일정 알려줘");
    t.answer();
    await t.run(2600);
    expect(t.talk.phase).toBe("speaking");
    expect(t.voiced).toEqual([FULL]);
    // Into her second sentence, the person cuts in, and says nothing more.
    t.cut();
    await t.run(2500);
    expect(t.talk.phase).toBe("off");
    await t.say("계속해");
    expect(t.voiced.at(-1)).toBe(REST);
    expect(t.asked).toEqual(["오늘 일정 알려줘"]);
  });

  test("go on resumes a streamed answer, with what streamed in after the cut", async () => {
    const t = desk(true);
    await t.say("오늘 일정 알려줘");
    expect(t.talk.phase).toBe("speaking");
    expect(t.voiced).toEqual([FIRST, "첫째는 열 시 회의예요."]);
    t.cut();
    // The rest of her answer comes in after the cut, and is not said.
    t.answer();
    await t.run(2500);
    expect(t.voiced).toHaveLength(2);
    await t.say("계속해");
    expect(t.voiced.at(-1)).toBe(REST);
    expect(t.asked).toHaveLength(1);
  });

  test("go on resumes from the start of the sentence she was in, cut in a piece of it", async () => {
    const t = desk(true, (text) =>
      text === "첫째는 열 시 회의예요." ? ["첫째는", "열 시 회의예요."] : [text],
    );
    await t.say("오늘 일정 알려줘");
    // Cut while her voice says the second piece of her second sentence.
    t.cut();
    t.answer();
    await t.run(2500);
    await t.say("계속해");
    expect(t.voiced.at(-1)).toBe(REST);
    expect(t.asked).toHaveLength(1);
  });

  test("say that again repeats her last answer whole", async () => {
    const t = desk();
    await t.say("오늘 일정 알려줘");
    t.answer();
    await t.run(1000);
    t.hushed();
    await t.run(8000);
    expect(t.talk.phase).toBe("off");
    await t.say("다시 말해 줘");
    expect(t.voiced.at(-1)).toBe(FULL);
    // Cut, it is still her whole answer.
    t.cut();
    await t.run(2500);
    await t.say("다시 말해");
    expect(t.voiced.at(-1)).toBe(FULL);
    expect(t.asked).toEqual(["오늘 일정 알려줘"]);
  });

  test("go on with nothing cut goes on to her", async () => {
    const t = desk();
    await t.say("계속해");
    expect(t.asked).toEqual(["계속해"]);
    t.answer();
    await t.run(1000);
    // Cut, then another line: "go on" has nothing left to resume.
    t.cut();
    await t.run(2500);
    await t.say("내일은?");
    expect(t.asked).toEqual(["계속해", "내일은?"]);
    t.answer();
    await t.run(1000);
    t.cut();
    await t.run(2500);
    // Cut, then stopped: nothing either.
    t.talk.cancel();
    await t.say("계속해");
    expect(t.asked).toEqual(["계속해", "내일은?", "계속해"]);
  });
});
