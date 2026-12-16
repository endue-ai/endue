/**
 * Acceptance tests of #1309 (JV-02c, ADR 0612): the person cuts in while she works. The caller
 * stopped her turn; her answer that comes in later is never said, what the person says after the
 * cut-in is her next line, and with nothing after it she says what she stopped.
 */
import { describe, expect, test, vi } from "vitest";
import type { Bands } from "../bridge/types";
import { past } from "./barge";
import { type Ear, type Reply, type Speech, Talk } from "./talk";

const flush = () => new Promise((r) => setTimeout(r, 0));
const SILENT: Bands = [0, 0, 0, 0, 0, 0, 0, 0, 0];
const LOUD: Bands = [0.3, 0.4, 0.4, 0.5, 0.5, 0.4, 0.3, 0.2, 0.1];
const STOPPED = "네, 멈췄어요: Safari.";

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

function desk() {
  let now = 0;
  const asked: string[] = [];
  const voiced: string[] = [];
  const later: string[] = [];
  const answers: ((reply: Reply) => void)[] = [];
  const ack = vi.fn((): Speech | null => null);
  const talk = new Talk({
    lang: () => "ko",
    openEar: async () => person("화면 정리해 줘"),
    answer: (text) => {
      asked.push(text);
      return new Promise((resolve) => answers.push(resolve));
    },
    hearing: () => {},
    typeInstead: () => {},
    failed: () => {},
    line: () => now,
    voice: (text) => {
      voiced.push(text);
      return { done: new Promise(() => {}), waitForEnd: true, stop: vi.fn() };
    },
    ack,
    later: (reply) => later.push(reply.text),
    setState: () => {},
    hush: vi.fn(),
  });
  const run = async (ms: number) => {
    for (const until = now + ms; now <= until; now += 50) {
      talk.update(now);
      await flush();
    }
  };
  const answer = (text: string) => {
    for (const resolve of answers.splice(0)) resolve({ text });
  };
  return { talk, run, asked, voiced, ack, answer, answers, later };
}

/** The work ear's cut: the ear past "잠깐", where the person said `words`. */
const cutEar = (words: string) => past(person(words), "잠깐");

describe("cutting in while she works", () => {
  test("a cut-in while she thinks stops the turn", async () => {
    const t = desk();
    t.talk.toggle(0);
    await t.run(2000);
    expect(t.talk.phase).toBe("thinking");
    const acks = t.ack.mock.calls.length;
    t.talk.cutIn(cutEar("잠깐"), STOPPED);
    expect(t.talk.phase).toBe("listening");
    // Her answer comes in after the cut: it is never said, and no ack follows.
    t.answer("화면을 정리했어요.");
    await t.run(3000);
    expect(t.voiced).not.toContain("화면을 정리했어요.");
    expect(t.ack.mock.calls.length).toBe(acks);
  });

  test("with nothing after the cut-in she says what she stopped", async () => {
    const t = desk();
    t.talk.toggle(0);
    await t.run(2000);
    t.talk.cutIn(cutEar("잠깐"), STOPPED);
    await t.run(3000);
    expect(t.voiced).toEqual([STOPPED]);
    expect(t.asked).toEqual(["화면 정리해 줘"]);
  });

  test("what follows the cut-in is her next line", async () => {
    const t = desk();
    // A typed turn works: her spoken turn is at rest.
    expect(t.talk.phase).toBe("off");
    t.talk.cutIn(cutEar("잠깐 메일 먼저 열어 줘"), STOPPED);
    expect(t.talk.phase).toBe("listening");
    await t.run(3000);
    expect(t.asked).toEqual(["메일 먼저 열어 줘"]);
    expect(t.voiced).not.toContain(STOPPED);
  });

  test("while she listens or speaks the ear is not hers to take", async () => {
    const t = desk();
    t.talk.toggle(0);
    await t.run(50);
    expect(t.talk.phase).toBe("listening");
    const ear = cutEar("잠깐");
    const close = vi.spyOn(ear, "close");
    t.talk.cutIn(ear, STOPPED);
    expect(close).toHaveBeenCalled();
  });

  test("an aside while she thinks: her line goes on, its answer comes later (ADR 0769)", async () => {
    const t = desk();
    t.talk.toggle(0);
    await t.run(2000);
    expect(t.talk.phase).toBe("thinking");
    const first = t.answers.splice(0);
    t.talk.cutIn(past(person("1번 어디까지"), ""), "", true);
    expect(t.talk.phase).toBe("listening");
    await t.run(3000);
    expect(t.asked).toEqual(["화면 정리해 줘", "1번 어디까지"]);
    // The first line's answer, once it comes, is hers too: shown and said later.
    for (const resolve of first) resolve({ text: "화면을 정리했어요." });
    await t.run(100);
    expect(t.later).toEqual(["화면을 정리했어요."]);
    // An aside with nothing after it passes without a word.
    const quiet = desk();
    quiet.talk.toggle(0);
    await quiet.run(2000);
    quiet.talk.cutIn(past(person(""), ""), "", true);
    await quiet.run(3000);
    expect(quiet.voiced).toEqual([]);
  });
});
