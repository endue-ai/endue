// Which lines of the person's rules are none (ADR 0892): the page says so of the same lines the
// core leaves out, read from the lines its own test reads (crates/desk-work).
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { tidy, wrongLines } from "./rules";

const root = join(import.meta.dirname, "../../../..");
const cases = readFileSync(join(root, "crates/desk-work/src/command/rules_lines.txt"), "utf8")
  .split("\n")
  .filter((line) => /^[+-]/u.test(line))
  .map((line) => ({ right: line.startsWith("+"), line: line.slice(1) }));

describe("the rules for command lines", () => {
  it("are read as the core reads them", () => {
    expect(cases.length).toBe(18);
    for (const { right, line } of cases)
      expect({ line, wrong: wrongLines(line) }).toEqual({ line, wrong: right ? [] : [1] });
  });

  it("names the lines that are none, from 1", () => {
    expect(wrongLines("allow npm test\nnpm run build\n\nask docker\nno; deny rm")).toEqual([2, 5]);
    expect(wrongLines("")).toEqual([]);
    expect(wrongLines("allow npm test\r\ndeny git push\r\n")).toEqual([]);
  });

  it("keeps them one a line, without what says nothing", () => {
    expect(tidy("  allow npm test  \n\n\n deny rm\r\n")).toBe("allow npm test\ndeny rm");
    expect(tidy(" \n ")).toBe("");
  });
});
