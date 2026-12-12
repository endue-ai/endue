// Which of her newest requests one protocol run made (#1395): those new since the run began, when
// each is one of its steps; a request of the person's between the steps keeps the run from being one.
import type { BrainActsResult } from "@endue-ai/bridge";
import { describe, expect, it } from "vitest";
import { emptyState, Store } from "../shell/state";
import { keepRun, keptRun, ledgerOf, onTop, runRequests } from "./protocol-acts";

const seen = (request: string, at: string) => ({ request, at, acts: [] });
const BEFORE: BrainActsResult = { requests: [seen("Tidy up", "t0")] };

describe("runRequests", () => {
  it("names the requests the run made, newest first", () => {
    const after = { requests: [seen("Go dark", "t2"), seen("Morning", "t1"), ...BEFORE.requests] };
    expect(runRequests(BEFORE, after, ["Tile  my windows", "Morning", "Go dark"])).toEqual([
      { request: "Go dark", at: "t2" },
      { request: "Morning", at: "t1" },
    ]);
  });

  it("is none when the run made none or a request of the person's came between", () => {
    expect(runRequests(BEFORE, BEFORE, ["Go dark"])).toBeUndefined();
    const after = {
      requests: [seen("Go dark", "t2"), seen("Open Mail", "t1"), ...BEFORE.requests],
    };
    expect(runRequests(BEFORE, after, ["Go dark", "Tile my windows"])).toBeUndefined();
  });

  it("matches a long line as the core names it, at most 200 characters", () => {
    const line = `${"word ".repeat(60)}end`;
    // Words single-spaced, then cut at 200 characters, as the core keeps it: a space may end it.
    const named = line.slice(0, 200);
    const after = { requests: [seen(named, "t1"), ...BEFORE.requests] };
    expect(runRequests(BEFORE, after, [line])).toHaveLength(1);
  });
});

describe("the kept run", () => {
  it("is on top only while its requests are her newest, in order", () => {
    const store = new Store(emptyState("en"));
    const run = { phrase: "work mode", requests: [{ request: "Go dark", at: "t2" }] };
    keepRun(store, run);
    expect(keptRun(store)).toBe(run);
    expect(onTop(run, { requests: [seen("Go dark", "t2"), ...BEFORE.requests] })).toBe(true);
    expect(onTop(run, { requests: [seen("Open Mail", "t3"), seen("Go dark", "t2")] })).toBe(false);
    keepRun(store, undefined);
    expect(keptRun(store)).toBeUndefined();
    expect(ledgerOf({})).toBeUndefined();
  });
});
