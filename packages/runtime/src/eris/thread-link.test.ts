// The task panel and Eris's threads point at each other (ADR 0767): what a pick names, which
// threads it matches, and which way a press near the desk is on.
import { describe, expect, it } from "vitest";
import { matches, NEAR, nearest, pickOf } from "./thread-link";

const mail = { task: 3, place: "app:endue.mail" };
const handed = { task: 3, place: "handed:claude:s1", helpers: ["b1", "b2"] };

describe("what the panel and the threads point at", () => {
  it("matches a task's threads, one step's, or the thread handed work runs on", () => {
    expect(matches(mail, { task: 3 })).toBe(true);
    expect(matches(handed, { task: 3 })).toBe(true);
    expect(matches(mail, { task: 4 })).toBe(false);
    expect(matches(mail, { task: 3, place: "app:endue.mail" })).toBe(true);
    expect(matches(handed, { task: 3, place: "app:endue.mail" })).toBe(false);
    // Handed work is found by its id, under its task or loose.
    expect(matches(handed, { helper: "b1" })).toBe(true);
    expect(matches(handed, { task: 9, helper: "b2" })).toBe(true);
    expect(matches(mail, { task: 3, helper: "b1" })).toBe(false);
  });

  it("opens a thread at its step, or at the newest handed task on it", () => {
    expect(pickOf(mail)).toEqual({ task: 3, place: "app:endue.mail" });
    expect(pickOf(handed)).toEqual({ task: 3, helper: "b2" });
  });

  it("finds the way a point is on, within a few pixels, the nearest first", () => {
    const thread = {
      id: "3:app:endue.mail",
      colour: "gold",
      phase: "on",
      since: 0,
      calls: 1,
    } as const;
    const straight = { thread, from: { x: 0, y: 0 }, to: { x: 400, y: 0 }, bend: 0 };
    const below = { ...straight, from: { x: 0, y: 10 }, to: { x: 400, y: 10 } };
    expect(nearest([straight, below], { x: 200, y: 3 })).toBe(straight);
    expect(nearest([straight, below], { x: 200, y: 8 })).toBe(below);
    expect(nearest([straight], { x: 200, y: NEAR + 2 })).toBeUndefined();
    expect(nearest([], { x: 0, y: 0 })).toBeUndefined();
  });
});
