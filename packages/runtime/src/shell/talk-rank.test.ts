// How the talk line's list rates a name against what was typed (ADR 0732): the palette's rule.
import { describe, expect, it } from "vitest";
import { better, CONTIGUOUS, rate, score } from "./talk-rank";

describe("how a name is rated against what was typed", () => {
  it("needs the characters in order, each starting a word or continuing a run", () => {
    expect(score("opf", "Open a file")).toBeGreaterThan(0);
    expect(score("fo", "Open a file")).toBe(0);
    // Letters inside a word do not start a match.
    expect(score("pen", "Open a file")).toBe(0);
    expect(score("", "anything")).toBe(1);
  });

  it("the whole query found in one piece counts most", () => {
    expect(score("term", "New terminal")).toBeGreaterThan(CONTIGUOUS);
    expect(score("nt", "New terminal")).toBeLessThan(CONTIGUOUS);
    expect(rate("term", "New terminal").whole).toBe(true);
    expect(rate("nt", "New terminal").whole).toBe(false);
  });

  it("the words in one piece at the start of a word match wherever that word stands", () => {
    // The walk spends the first letter on "Terminal"; the words are still there whole.
    expect(rate("tips", "Terminal tips").whole).toBe(true);
    expect(score("tops", "Terminal tips")).toBe(0);
    // Inside a word they are no match, as before.
    expect(score("pen", "Open a file")).toBe(0);
  });

  it("a match in the label comes before one in the id or the keywords alone", () => {
    const byLabel = { ...rate("sett", "Settings", ["desk.settings.open"]), index: 1 };
    const byKeyword = { ...rate("sett", "Preferences", ["settings"]), index: 0 };
    expect(byKeyword.whole).toBe(true);
    expect([byKeyword, byLabel].sort(better)).toEqual([byLabel, byKeyword]);
  });

  it("between two that match as well, the one that does by its own name comes first", () => {
    const read = { ...rate("sett", "Read settings", ["settings"]), index: 0 };
    const settings = { ...rate("sett", "Settings", ["settings"]), index: 1 };
    expect(read.score).toBe(settings.score);
    expect([read, settings].sort(better)).toEqual([settings, read]);
  });
});
