import type { Language } from "@endue-ai/bridge";
import { describe, expect, test } from "vitest";
import type { Bands } from "../bridge/types";
import type { ErisState } from "./states";
import { type Ear, type HandsFreeHeard, HOLD_MS, type Reply, Talk, type TalkDeps } from "./talk";

const flush = () => new Promise((r) => setTimeout(r, 0));
const SILENT: Bands = [0, 0, 0, 0, 0, 0, 0, 0, 0];
const LOUD: Bands = [0.3, 0.4, 0.4, 0.5, 0.5, 0.4, 0.3, 0.2, 0.1];

/** A microphone that hears `words` from `from` to `to`, all of them as the words so far. */
function mic(from: number, to: number, words: string, closed: string[]): Ear {
  let now = 0;
  return {
    live: true,
    words: true,
    bands: (at) => {
      now = at;
      return at >= from && at < to ? LOUD : SILENT;
    },
    interim: () => (now >= from ? words : ""),
    close: async () => {
      closed.push(words);
      return words;
    },
  };
}

/**
 * Hands-free use with the ears it opens in turn and what voice.hear answers for each final line
 * (`partial:<text>` for a line still being said).
 */
function handsFree(
  ears: Ear[],
  answers: Record<string, HandsFreeHeard>,
  on = () => true,
  lang: Language = "ko",
) {
  const heard: Array<[string, boolean]> = [];
  const hearsIn = new Set<string>();
  const shown: Array<[string, string]> = [];
  const asked: string[] = [];
  const lines: string[] = [];
  const states: ErisState[] = [];
  let opened = 0;
  let now = 0;
  const deps: TalkDeps = {
    lang: () => lang,
    openEar: async () => ears[opened++] ?? "none",
    answer: async (text): Promise<Reply> => {
      asked.push(text);
      return { text: "네." };
    },
    hearing: () => {},
    typeInstead: () => {},
    failed: () => {},
    line: (text) => {
      lines.push(text);
      return now;
    },
    voice: () => null,
    setState: (s) => states.push(s),
    hush: () => {},
    handsFree: () =>
      on()
        ? {
            hear: async (text, final, spoken) => {
              heard.push([text, final]);
              hearsIn.add(spoken);
              // As the core answers: a line still being said is quiet unless it settled.
              return answers[final ? text : `partial:${text}`] ?? { heard: "quiet" };
            },
          }
        : undefined,
    shown: (line, mark) => shown.push([line, mark]),
  };
  const talk = new Talk(deps);
  const run = async (until: number, step = 50) => {
    for (; now <= until; now += step) {
      talk.update(now);
      await flush();
    }
  };
  return { talk, run, heard, hearsIn, shown, asked, lines, states, opened: () => opened };
}

describe("hands-free use", () => {
  test("a command that stood for the hold time runs before the line ends, and she listens again", async () => {
    const closed: string[] = [];
    const t = handsFree([mic(100, 5000, "아래로", closed), mic(99999, 99999, "", closed)], {
      "partial:아래로": { heard: "shown", line: "“아래로”", mark: "done" },
    });
    t.talk.toggle(0);
    await t.run(100 + HOLD_MS + 200);
    expect(t.heard).toEqual([["아래로", false]]);
    expect(t.shown).toEqual([["“아래로”", "done"]]);
    // No turn of hers, nothing said, the first ear closed and the next one open.
    expect(t.asked).toEqual([]);
    expect(t.lines).toEqual([]);
    expect(closed).toEqual(["아래로"]);
    expect(t.opened()).toBe(2);
    expect(t.talk.phase).toBe("listening");
  });

  test("a line the grammar does not cover becomes her turn, and she listens again after speaking", async () => {
    const closed: string[] = [];
    const line = "어제 지민이 보낸 견적서 찾아 줘";
    const t = handsFree([mic(100, 600, line, closed), mic(99999, 99999, "", closed)], {
      [line]: { heard: "eris", text: line, line: `“${line}”`, mark: "working" },
    });
    t.talk.toggle(0);
    await t.run(4000);
    // The partial was tried once and left alone; the final words went to her.
    expect(t.heard).toEqual([
      [line, false],
      [line, true],
    ]);
    expect(t.asked).toEqual([line]);
    expect(t.lines).toEqual(["네."]);
    await t.run(6000);
    expect(t.opened()).toBe(2);
    expect(t.talk.phase).toBe("listening");
  });

  test("silence says nothing and a handled final line shows its one line", async () => {
    const closed: string[] = [];
    const t = handsFree(
      [
        mic(99999, 99999, "", closed),
        mic(8200, 8600, "재시동", closed),
        mic(99999, 99999, "", closed),
      ],
      { 재시동: { heard: "shown", line: "“재시동” 할까요? “응” 또는 “취소”", mark: "asking" } },
    );
    t.talk.toggle(0);
    await t.run(8100);
    // Eight silent seconds: no "I didn't catch that", just the next ear.
    expect(t.lines).toEqual([]);
    expect(t.opened()).toBe(2);
    await t.run(11000);
    expect(t.heard.at(-1)).toEqual(["재시동", true]);
    expect(t.shown).toEqual([["“재시동” 할까요? “응” 또는 “취소”", "asking"]]);
    expect(t.asked).toEqual([]);
    expect(t.opened()).toBe(3);
  });

  test("turned off, a turn is as it always was and nothing listens again", async () => {
    const closed: string[] = [];
    let on = true;
    const t = handsFree(
      [mic(100, 600, "안녕", closed), mic(99999, 99999, "", closed)],
      {},
      () => on,
    );
    on = false;
    t.talk.toggle(0);
    await t.run(9000);
    expect(t.heard).toEqual([]);
    expect(t.asked).toEqual(["안녕"]);
    expect(t.opened()).toBe(1);
    expect(t.talk.phase).toBe("off");
  });

  test("escape ends the loop", async () => {
    const closed: string[] = [];
    const t = handsFree([mic(99999, 99999, "", closed), mic(99999, 99999, "", closed)], {});
    t.talk.toggle(0);
    await t.run(500);
    expect(t.talk.phase).toBe("listening");
    t.talk.cancel();
    await t.run(9000);
    expect(t.talk.phase).toBe("off");
    expect(t.opened()).toBe(1);
  });

  test("she hears Korean on a Korean desk and English on any other (ADR 0458)", async () => {
    for (const [lang, spoken] of [
      ["ko", "ko"],
      ["de", "en"],
      ["ja", "en"],
    ] as const) {
      const t = handsFree([mic(100, 1500, "down", [])], {}, () => true, lang);
      t.talk.toggle(0);
      await t.run(6000);
      expect(t.heard).toContainEqual(["down", true]);
      expect([...t.hearsIn]).toEqual([spoken]);
    }
  });
});
