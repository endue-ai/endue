import { describe, expect, it } from "vitest";
import { looksOf } from "./looks";

// Which of her calls only look (ADR 0802): what only reads, and what only moves the view.
describe("a call that only looks", () => {
  const looks = looksOf({ readOnly: (id) => id === "endue.browser.read" });

  it("is one whose command only reads", () => {
    expect(looks("endue.browser.read")).toBe(true);
  });

  it("is one that only moves what a window shows", () => {
    for (const command of ["endue.browser.go", "endue.browser.scroll", "endue.reader.find"])
      expect(looks(command)).toBe(true);
  });

  it("is not one that may make or change something", () => {
    for (const command of ["endue.browser.type", "endue.notes.create", "endue.terminal.run"])
      expect(looks(command)).toBe(false);
  });

  it("is read from the last word alone when the registry does not know the command", () => {
    expect(looksOf(undefined)("endue.browser.back")).toBe(true);
    expect(looksOf(undefined)("endue.sheets.write")).toBe(false);
  });
});
