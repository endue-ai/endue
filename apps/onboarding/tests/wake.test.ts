// Her name, learned in the first run (ADR 0810): three sayings, a miss asked for again, two misses
// in a row or a desk that cannot learn it go on without the rest.
import { describe, expect, it } from "vitest";
import { nextScene, order, RESUMABLE } from "../ui/flow.js";
import { STEP_OF } from "../ui/progress.js";
import { afterSaying, lineAfter, MISSES, SAYINGS } from "../ui/wake.js";

describe("learning her name", () => {
  it("is done once the desk has three sayings", () => {
    let at = { learned: 0, misses: 0 };
    for (let n = 1; n <= SAYINGS; n++) {
      const next = afterSaying(at, { heard: true, sayings: n });
      expect(next.learned).toBe(n);
      expect(next.done).toBe(n === SAYINGS);
      at = next;
    }
    expect(afterSaying({ learned: 2, misses: 0 }, { heard: true, sayings: 3 }).learnedAll).toBe(
      true,
    );
  });

  it("asks again after a miss, and leaves it for later after two in a row", () => {
    const once = afterSaying({ learned: 1, misses: 0 }, { heard: false });
    expect(once).toEqual({ learned: 1, misses: 1, done: false, learnedAll: false });
    const heard = afterSaying(once, { heard: true, sayings: 2 });
    expect(heard.misses).toBe(0);
    const twice = afterSaying(afterSaying(heard, { heard: false }), { heard: false });
    expect(twice).toEqual({ learned: 2, misses: MISSES, done: true, learnedAll: false });
  });

  it("says what comes next by the sayings it has", () => {
    expect(lineAfter(SAYINGS)).toBe("wake.done");
    expect(lineAfter(1)).toBe("wake.some");
    expect(lineAfter(0)).toBe("wake.later");
  });

  it("stops at once where the desk cannot learn it", () => {
    expect(afterSaying({ learned: 0, misses: 0 }, null)).toEqual({
      learned: 0,
      misses: 0,
      done: true,
      learnedAll: false,
    });
  });
});

describe("the scene", () => {
  it("comes right after the person's name only where her name was kept on", () => {
    expect(order()).not.toContain("hey");
    expect(order({ setup: { hey: false } })).not.toContain("hey");
    const kept = { setup: { hey: true }, micAsked: true, name: "Ada" };
    expect(nextScene("name", kept)).toBe("hey");
    expect(nextScene("hey", kept)).toBe("sign-in");
    expect(nextScene("name", { ...kept, skipped: true })).toBe("hey");
    expect(nextScene("hey", { ...kept, skipped: true })).toBe("task");
  });

  it("is asked once, resumes there, and belongs to Meet on the rail", () => {
    const state = { setup: { hey: true }, micAsked: true, name: "Ada", skipped: true };
    expect(nextScene("agents", { ...state, heyLearned: false })).toBe("task");
    expect(RESUMABLE).toContain("hey");
    expect(STEP_OF.hey).toBe("meet");
  });
});
