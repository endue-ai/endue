/**
 * Acceptance tests of #1271 (ADR 0611): a line ends by what was heard, not after a fixed silence. A
 * complete line ends after a short pause; an unfinished one ("메일 쓰고 그리고") waits through a
 * pause of a second for the rest; a long dictated line is not cut at 15 s.
 */
import type { Language } from "@endue-ai/bridge";
import { describe, expect, test } from "vitest";
import type { Bands } from "../bridge/types";
import { END_COMPLETE_MS } from "./endpoint";
import { type Ear, Talk } from "./talk";

const flush = () => new Promise((r) => setTimeout(r, 0));
const SILENT: Bands = [0, 0, 0, 0, 0, 0, 0, 0, 0];
const LOUD: Bands = [0.3, 0.4, 0.4, 0.5, 0.5, 0.4, 0.3, 0.2, 0.1];

/** A recorded line: loud through each span, each word heard from its ms on. */
function recorded(spans: [number, number][], words: [string, number][], lang: Language) {
  let now = 0;
  let closed = 0;
  const join = lang === "ja" || lang === "zh" ? "" : " ";
  const heard = () =>
    words
      .filter(([, at]) => at <= now)
      .map(([word]) => word)
      .join(join);
  const ear: Ear = {
    live: true,
    words: true,
    bands: (at) => {
      now = at;
      return spans.some(([from, to]) => at >= from && at < to) ? LOUD : SILENT;
    },
    interim: heard,
    close: async () => {
      closed++;
      return heard();
    },
  };
  return { ear, closed: () => closed };
}

function desk(ear: Ear, lang: Language) {
  let now = 0;
  const asked: string[] = [];
  const talk = new Talk({
    lang: () => lang,
    openEar: async () => ear,
    answer: async (text) => {
      asked.push(text);
      return { text: "네." };
    },
    hearing: () => {},
    typeInstead: () => {},
    failed: () => {},
    line: () => now,
    voice: () => null,
    setState: () => {},
    hush: () => {},
  });
  const run = async (until: number, step = 20) => {
    for (; now <= until; now += step) {
      talk.update(now);
      await flush();
    }
  };
  return { talk, run, asked };
}

describe("where a spoken line ends", () => {
  test("the line ends by what was heard", async () => {
    const line = recorded(
      [
        [0, 1200],
        [2200, 2700],
      ],
      [
        ["메일", 0],
        ["쓰고", 400],
        ["그리고", 900],
        ["보내줘", 2300],
      ],
      "ko",
    );
    const t = desk(line.ear, "ko");
    t.talk.toggle(0);
    // A second's pause after "그리고" does not end the line.
    await t.run(2180);
    expect(t.talk.phase).toBe("listening");
    // "보내줘" ends it after the short pause.
    await t.run(2700 + END_COMPLETE_MS + 20);
    expect(t.talk.phase).not.toBe("listening");
    await t.run(4000);
    expect(t.asked).toEqual(["메일 쓰고 그리고 보내줘"]);
    expect(line.closed()).toBe(1);

    const complete = recorded(
      [[0, 500]],
      [
        ["open", 0],
        ["mail", 250],
      ],
      "en",
    );
    const quick = desk(complete.ear, "en");
    quick.talk.toggle(0);
    await quick.run(800);
    expect(quick.talk.phase).toBe("listening");
    await quick.run(500 + END_COMPLETE_MS + 20);
    expect(quick.talk.phase).toBe("thinking");
  });

  test("a long dictated line is not cut at 15 s", async () => {
    const words = Array.from({ length: 130 }, (_, i): [string, number] => [`word${i}`, i * 300]);
    const line = recorded([[0, 40_000]], words, "en");
    const t = desk(line.ear, "en");
    t.talk.toggle(0);
    await t.run(39_000, 50);
    expect(t.talk.phase).toBe("listening");
    expect(line.closed()).toBe(0);
    await t.run(42_000, 50);
    expect(t.talk.phase).not.toBe("listening");
    await t.run(46_000, 50);
    expect(t.asked).toHaveLength(1);
    expect(t.asked[0]?.split(" ")).toHaveLength(130);
  });
});
