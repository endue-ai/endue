/**
 * A promised sheet as it fills in (ADR 0951): at the pace of a hand, in another shape than it began
 * with, and with the person's own hand in it; the file holds the whole draft whatever happens.
 */
import { describe, expect, it } from "vitest";
import { blankSheet, fillSheet, keepEdits } from "./sheet";

const COLUMNS = ["항목", "금액"];
const rows = [
  ["기본", "1"],
  ["합계", "2"],
];

function desk(over: { edit?: (n: number) => boolean; read?: unknown; still?: boolean } = {}) {
  const log: string[] = [];
  const written: string[] = [];
  const waits: number[] = [];
  let edits = 0;
  const deps = {
    commands: {
      run: async (id: string, args: unknown) => {
        const { range } = args as { range?: string };
        log.push(range ? `${id} ${range}` : id);
        if (id === "endue.sheets.edit" && over.edit?.(++edits) === false) throw new Error("away");
        return id === "endue.sheets.read" ? over.read : undefined;
      },
    },
    files: { write: async (_: string, text: string) => void written.push(text) },
    wait: async (ms: number) => void waits.push(ms),
    still: () => over.still === true,
  };
  return { deps: deps as never, log, written, waits };
}

describe("a sheet that fills in", () => {
  it("sets a cell at a time, no slower than the whole takes in the end", async () => {
    const one = desk();
    await fillSheet(one.deps, "p", COLUMNS, { columns: COLUMNS, rows });
    expect(one.log.filter((l) => l.includes("edit"))).toEqual([
      "endue.sheets.edit A2",
      "endue.sheets.edit B2",
      "endue.sheets.edit A3",
      "endue.sheets.edit B3",
    ]);
    expect(one.waits).toEqual([225, 225, 225, 225]);
    expect(one.written.at(-1)).toBe("\uFEFF항목,금액\r\n기본,1\r\n합계,2\r\n");
    const many = desk();
    const long = Array.from({ length: 30 }, () => ["a", "b"]);
    await fillSheet(many.deps, "p", COLUMNS, { columns: COLUMNS, rows: long });
    expect(many.waits.reduce((a, b) => a + b, 0)).toBeCloseTo(3600);
  });

  it("takes the draft's own shape before it fills, when that is another", async () => {
    const { deps, log, written } = desk();
    const wide = { columns: ["a", "b", "c"], rows: [["1", "", "3"]] };
    await fillSheet(deps, "p", COLUMNS, wide);
    expect(written[0]).toBe("\uFEFFa,b,c\r\n,,\r\n");
    expect(log.slice(0, 3)).toEqual([
      "desk.files.revert",
      "endue.sheets.edit A2",
      "endue.sheets.edit C2",
    ]);
  });

  it("keeps what the person typed meanwhile, and drops the blank rows at the end", async () => {
    const values = [COLUMNS, ["기본", "1"], ["합계", "3"], ["", ""], ["", ""]];
    const { deps, written } = desk({ read: { values, unsaved: true, more: false } });
    await fillSheet(deps, "p", COLUMNS, { columns: COLUMNS, rows });
    expect(written.at(-1)).toBe("\uFEFF항목,금액\r\n기본,1\r\n합계,3\r\n");
  });

  it("writes the whole draft when the person turned to another file, or nothing moves", async () => {
    for (const { deps, written } of [desk({ edit: (n) => n < 2 }), desk({ still: true })]) {
      await fillSheet(deps, "p", COLUMNS, { columns: COLUMNS, rows });
      expect(written.at(-1)).toBe("\uFEFF항목,금액\r\n기본,1\r\n합계,2\r\n");
    }
  });
});

describe("a sheet before it goes", () => {
  it("is written again only with edits nobody saved, and never from part of it", async () => {
    const values = [COLUMNS, ["기본", "9"]];
    const edited = desk({ read: { values, unsaved: true } });
    await keepEdits(edited.deps, "p");
    expect(edited.written).toEqual(["\uFEFF항목,금액\r\n기본,9\r\n"]);
    for (const read of [
      { values, unsaved: false },
      { values, unsaved: true, more: true },
      { values: null, unsaved: true },
      undefined,
    ]) {
      const { deps, written } = desk({ read });
      await keepEdits(deps, "p");
      expect(written).toEqual([]);
    }
  });

  it("begins with its heading and blank rows", () => {
    expect(blankSheet(COLUMNS)).toBe(`\uFEFF항목,금액\r\n${",\r\n".repeat(5)}`);
  });
});
