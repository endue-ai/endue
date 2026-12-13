/**
 * ADR 0728: a click while she thinks about a line lets that line's turn go on and opens her ear;
 * its answer comes later, and the next line is heard and answered meanwhile. Escape still drops it.
 */
import { describe, expect, test } from "vitest";
import type { Bands } from "../bridge/types";
import { type Ear, type Reply, Talk } from "./talk";

const flush = () => new Promise((r) => setTimeout(r, 0));
const SILENT: Bands = [0, 0, 0, 0, 0, 0, 0, 0, 0];
const LOUD: Bands = [0.3, 0.4, 0.4, 0.5, 0.5, 0.4, 0.3, 0.2, 0.1];

/** An ear loud from `from` to `to` that hears `words`. */
function mic(clock: () => number, from: number, to: number, words: string): Ear {
  return {
    live: true,
    words: true,
    bands: (at) => (at >= from && at < to ? LOUD : SILENT),
    interim: () => (clock() >= from ? words : ""),
    close: async () => words,
  };
}

function desk() {
  let now = 0;
  const ears: Ear[] = [];
  const asked: string[] = [];
  const later: Reply[] = [];
  const answers = new Map<string, (reply: Reply) => void>();
  const talk = new Talk({
    lang: () => "en",
    openEar: async () => ears.shift() ?? "none",
    answer: (text) => {
      asked.push(text);
      return new Promise<Reply>((resolve) => answers.set(text, resolve));
    },
    later: (reply) => later.push(reply),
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
  return { talk, run, asked, later, answers, ears, clock: () => now, at: () => now };
}

describe("listening while a line of hers works (ADR 0728)", () => {
  test("a click while she thinks opens her ear, and the first answer comes later", async () => {
    const d = desk();
    d.ears.push(
      mic(d.clock, 0, 400, "tidy my inbox"),
      mic(d.clock, 2100, 2500, "open the calendar"),
    );
    d.talk.toggle(0);
    await d.run(2000);
    expect(d.talk.phase).toBe("thinking");
    expect(d.asked).toEqual(["tidy my inbox"]);
    d.talk.toggle(d.at());
    await d.run(4000);
    expect(d.asked).toEqual(["tidy my inbox", "open the calendar"]);
    d.answers.get("open the calendar")?.({ text: "The calendar is open." });
    await d.run(4500);
    expect(d.later).toEqual([]);
    d.answers.get("tidy my inbox")?.({ text: "Your inbox is tidy." });
    await d.run(5000);
    expect(d.later).toEqual([{ text: "Your inbox is tidy." }]);
  });

  test("Escape while she thinks drops the answer, as before", async () => {
    const d = desk();
    d.ears.push(mic(d.clock, 0, 400, "tidy my inbox"));
    d.talk.toggle(0);
    await d.run(2000);
    d.talk.cancel();
    d.answers.get("tidy my inbox")?.({ text: "Your inbox is tidy." });
    await d.run(3000);
    expect(d.later).toEqual([]);
  });
});
