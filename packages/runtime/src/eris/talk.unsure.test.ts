import { describe, expect, test } from "vitest";
import type { Bands } from "../bridge/types";
import { type Ear, type HandsFreeHeard, type Reply, Talk, type TalkDeps } from "./talk";

// #1318 (ADR 0660): a line that almost said a name or a command comes back from voice.hear with a
// question to `say`. She says it as her reply, shows it with its mark, and hears the answer as the
// next line, with no turn of hers for the question.

const flush = () => new Promise((r) => setTimeout(r, 0));
const SILENT: Bands = [0, 0, 0, 0, 0, 0, 0, 0, 0];
const LOUD: Bands = [0.3, 0.4, 0.4, 0.5, 0.5, 0.4, 0.3, 0.2, 0.1];
const QUESTION = "Seed요, Sid요?";
const LINE = "시드한테 보고서 부탁해";

function mic(from: number, to: number, words: string): Ear {
  let now = 0;
  return {
    live: true,
    words: true,
    bands: (at) => {
      now = at;
      return at >= from && at < to ? LOUD : SILENT;
    },
    interim: () => (now >= from ? words : ""),
    close: async () => words,
  };
}

/** Hands-free use answering each final line from `answers`; `wake` opens her ear by her name. */
function desk(ears: Ear[], answers: Record<string, HandsFreeHeard>, wake?: { followUp: number }) {
  const heard: string[] = [];
  const shown: Array<[string, string]> = [];
  const asked: string[] = [];
  const lines: string[] = [];
  let opened = 0;
  let now = 0;
  const deps: TalkDeps = {
    lang: () => "ko",
    openEar: async () => ears[opened++] ?? "none",
    answer: async (text): Promise<Reply> => {
      asked.push(text);
      return { text: "네, Seed에게 맡길게요." };
    },
    hearing: () => {},
    typeInstead: () => {},
    failed: () => {},
    line: (text) => {
      lines.push(text);
      return now;
    },
    voice: () => null,
    setState: () => {},
    hush: () => {},
    handsFree: () => ({
      hear: async (text, final) => {
        if (final) heard.push(text);
        return (final && answers[text]) || { heard: "quiet" };
      },
    }),
    ...(wake ? { listensAgain: () => false, followUp: () => wake.followUp } : {}),
    shown: (line, mark) => shown.push([line, mark]),
  };
  const talk = new Talk(deps);
  const run = async (until: number) => {
    for (; now <= until; now += 50) {
      talk.update(now);
      await flush();
    }
  };
  return { talk, run, heard, shown, asked, lines, opened: () => opened };
}

const answers: Record<string, HandsFreeHeard> = {
  [LINE]: { heard: "shown", line: QUESTION, mark: "asking", say: QUESTION },
  "첫 번째요": { heard: "eris", text: "Seed한테 보고서 부탁해", line: "“Seed”", mark: "working" },
};

describe("a question back", () => {
  test("is said aloud, and the answer is the next line", async () => {
    const t = desk(
      [mic(100, 600, LINE), mic(6000, 6500, "첫 번째요"), mic(99999, 99999, "")],
      answers,
    );
    t.talk.toggle(0);
    await t.run(5800);
    expect(t.shown).toEqual([[QUESTION, "asking"]]);
    expect(t.lines).toEqual([QUESTION]);
    // No turn of hers for the question, and her ear is open again for the answer.
    expect(t.asked).toEqual([]);
    expect(t.opened()).toBe(2);
    expect(t.talk.phase).toBe("listening");
    await t.run(12000);
    expect(t.heard).toEqual([LINE, "첫 번째요"]);
    expect(t.asked).toEqual(["Seed한테 보고서 부탁해"]);
    expect(t.lines).toEqual([QUESTION, "네, Seed에게 맡길게요."]);
  });

  test("where her name opens her ear, the follow-up window hears the answer", async () => {
    const ears = [mic(100, 600, LINE), mic(6000, 6500, "첫 번째요"), mic(99999, 99999, "")];
    const t = desk(ears, answers, { followUp: 8 });
    t.talk.toggle(0);
    await t.run(12000);
    expect(t.lines[0]).toBe(QUESTION);
    expect(t.heard).toEqual([LINE, "첫 번째요"]);
    expect(t.asked).toEqual(["Seed한테 보고서 부탁해"]);
  });

  test("a line shown with no question is not said", async () => {
    const shownOnly = { [LINE]: { heard: "shown", line: "“볼륨 올려”", mark: "done" } as const };
    const t = desk([mic(100, 600, LINE), mic(99999, 99999, "")], shownOnly);
    t.talk.toggle(0);
    await t.run(6000);
    expect(t.shown).toEqual([["“볼륨 올려”", "done"]]);
    expect(t.lines).toEqual([]);
    expect(t.opened()).toBe(2);
  });
});
