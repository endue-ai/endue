// The baton between agents on Eris's threads (JN-03, ADR 0766): what its chip says, and where it
// is as it rides back into her, stays with her and rides out to the next agent.
import { describe, expect, it } from "vitest";
import { emptyState } from "../shell/state";
import type { Helper } from "./delegation-tasks";
import type { BatonWay } from "./thread-baton";
import { batonAt, batonLabel, legsOf, RELAY_MS, Relays, STAY_MS } from "./thread-baton";
import { CHIP_AT } from "./thread-draw";
import { BACK_MS } from "./threads";

const BATON = [
  "From Codex (task b1-1) in session (s-1), folder /repo:",
  "- Done: tests pass",
  "- Files it changed: a.ts, b.ts",
  "",
  "From Gemini (task b1-3):",
  "- Done: wrote the notes",
  "- Files it changed: notes.md",
  "",
  "The person adds:",
  "- use pnpm",
].join("\n");

const helper = (id: string, state: Helper["state"], more: Partial<Helper> = {}): Helper => ({
  id,
  batch: "b1",
  source: "local",
  agent: "claude",
  name: "Claude",
  task: "Fix it",
  state,
  text: "",
  ...more,
});

/** A way 600 px long, straight: a baton stays with her 8% of the way out. */
const way = (baton: BatonWay["thread"]["baton"], more: Partial<BatonWay["thread"]> = {}) => ({
  thread: {
    id: "1:handed:b1-2",
    colour: "blue" as const,
    phase: "on" as const,
    since: 0,
    calls: 1,
    baton,
    ...more,
  },
  from: { x: 0, y: 0 },
  to: { x: 600, y: 0 },
  bend: 0,
});
const HELD = 0.08;

describe("what a baton's chip says", () => {
  it("reads each agent's part of the baton: who, from which task, how many files", () => {
    expect(legsOf(BATON)).toEqual([
      { name: "Codex", task: "b1-1", files: 2 },
      { name: "Gemini", task: "b1-3", files: 1 },
    ]);
  });

  it("names who it comes from, the files they changed and the lines the person added", () => {
    const s = {
      ...emptyState("en"),
      helpers: [helper("b1-2", "queued", { baton: BATON, added: ["use pnpm"] })],
    };
    const next = { name: "Claude", helpers: ["b1-2"], baton: "held" as const };
    expect(batonLabel(s, next)).toBe("Baton · Codex, Gemi… · 3 files · +1 line");
    expect(batonLabel({ ...s, lang: "ko" }, next)).toBe("바통 · Codex, Gemini · 파일 3개 · +1줄");
    // The thread it rides back on carries its own agent's part.
    const back = { name: "Codex", helpers: ["b1-1"], baton: "back" as const };
    expect(batonLabel(s, back)).toBe("Baton · Codex · 2 files");
    expect(batonLabel(s, { ...next, baton: undefined })).toBeUndefined();
    // Before the baton is read, the thread's own agent is named.
    expect(batonLabel({ ...s, helpers: [] }, back)).toBe("Baton · Codex");
  });
});

describe("where a baton is", () => {
  it("rides the tip of the thread it came from back into her, and goes in with it", () => {
    const back = way("back", { phase: "back" });
    // It waits where a line stands until the tip reaches it.
    expect(batonAt(back, 0, 0, false, false)).toEqual({ t: CHIP_AT, moves: true });
    const half = batonAt(back, 0, BACK_MS / 4, false, false)?.t ?? 0;
    expect(half).toBeGreaterThan(HELD);
    expect(half).toBeLessThan(CHIP_AT);
    expect(batonAt(back, 0, BACK_MS, false, false)).toBeUndefined();
  });

  it("stays with her while held, and rides out to the next agent, stays a moment and goes", () => {
    expect(batonAt(way("held"), 0, 5000, false, false)).toEqual({ t: HELD, moves: false });
    const out = way("out");
    expect(batonAt(out, 0, 0, false, false)?.t).toBeCloseTo(HELD);
    const mid = batonAt(out, 0, RELAY_MS / 2, false, false)?.t ?? 0;
    expect(mid).toBeGreaterThan(HELD);
    expect(mid).toBeLessThan(CHIP_AT);
    // It stays where the thread's line stands, short of the agent's face.
    expect(batonAt(out, 0, RELAY_MS, false, false)?.t).toBe(CHIP_AT);
    expect(batonAt(out, 0, RELAY_MS + STAY_MS - 1, false, false)?.t).toBe(CHIP_AT);
    expect(batonAt(out, 0, RELAY_MS + STAY_MS, false, false)).toBeUndefined();
    // On a thread still growing out it never runs ahead of the thread.
    const growing = batonAt(way("out", { phase: "out" }), 0, 100, false, false)?.t ?? 1;
    expect(growing).toBeLessThan(0.5);
    // While another still rides back into her, it waits with her.
    expect(batonAt(out, 0, RELAY_MS / 2, false, true)?.t).toBe(HELD);
  });

  it("with reduced motion nothing rides: the chip shows near the next agent's end only", () => {
    expect(batonAt(way("back", { phase: "back" }), 0, 0, true, false)).toBeUndefined();
    expect(batonAt(way("out"), 0, 0, true, false)).toEqual({ t: CHIP_AT, moves: false });
    expect(batonAt(way("out"), 0, STAY_MS, true, false)).toBeUndefined();
  });

  it("one going out sets off once no other is still on its way into her", () => {
    const relays = new Relays();
    const back = {
      ...way("back", { phase: "back" }),
      thread: { ...way("back", { phase: "back" }).thread, id: "1:handed:b1-1" },
    };
    const out = way("out");
    const at = (now: number) =>
      Object.fromEntries(
        relays.spots([out, back], now, false).map((p) => [p.way.thread.id, p.spot.t]),
      );
    expect(at(0)).toEqual({ "1:handed:b1-2": HELD, "1:handed:b1-1": CHIP_AT });
    expect(at(200)["1:handed:b1-2"]).toBe(HELD);
    // The one coming back is in her by 400 ms: the other rides out from 200 ms, not from 0.
    const then = at(400);
    expect(then["1:handed:b1-1"]).toBeUndefined();
    expect(then["1:handed:b1-2"]).toBeGreaterThan(HELD);
    expect(then["1:handed:b1-2"]).toBeLessThan(batonAt(out, 0, 400, false, false)?.t ?? 0);
  });
});
