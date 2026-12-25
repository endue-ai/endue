// What agents did lately, as the page lists it (ADR 0123): the same act of the same agent in the same
// app, one after another, is one row with its count and the newest time; a row names its app only
// when the act does not already name it.
import { describe, expect, it } from "vitest";
import { grouped, rowText } from "../ui/recent.js";
import { say, sayIn } from "./say";

const row = (what: string, when: string, state = "done", app = "Google Chrome") => ({
  who: "Eris",
  what,
  app,
  state,
  when,
});

describe("lately", () => {
  it("makes a run of the same act one row, at its newest time", () => {
    const rows = [
      row("bring it to the front", "21:34:40"),
      row("bring it to the front", "21:33:56"),
      row("bring it to the front", "21:33:05"),
      row("type", "21:30:00"),
      row("bring it to the front", "21:29:00"),
    ];
    expect(grouped(rows).map((r) => [r.what, r.when, r.count])).toEqual([
      ["bring it to the front", "21:34:40", 3],
      ["type", "21:30:00", 1],
      ["bring it to the front", "21:29:00", 1],
    ]);
  });

  it("keeps apart what failed, what another app got and what another agent did", () => {
    const rows = [
      row("type", "1"),
      row("type", "2", "failed"),
      row("type", "3", "done", "Notes"),
      { ...row("type", "4", "done", "Notes"), who: "Codex" },
    ];
    expect(grouped(rows).map((r) => r.count)).toEqual([1, 1, 1, 1]);
    expect(grouped([])).toEqual([]);
  });

  it("names the app once: not again when the act already says it", () => {
    const ko = sayIn("ko");
    const named = row("Google Chrome 앞으로 가져오기", "1");
    expect(rowText(named, ko)).toBe(ko("recent.row", { who: "Eris", what: named.what }));
    const bare = row("type", "1", "done", "Notes");
    expect(rowText(bare, say)).toBe(
      say("recent.rowIn", { who: "Eris", what: "type", app: "Notes" }),
    );
    expect(rowText({ ...bare, app: "" }, say)).toBe(
      say("recent.row", { who: "Eris", what: "type" }),
    );
  });
});
