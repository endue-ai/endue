// A file the window cannot draw says what is wrong with it: its size, what it is, or its orbit.
import { describe, expect, it } from "vitest";
import { importProblem, readSmallBody } from "../ui/import-body.js";

const t = (id: string) => id;
const problem = (read: () => unknown) => {
  try {
    read();
  } catch (error) {
    return importProblem(error, t);
  }
  return undefined;
};
const names = ["a", "e", "i", "om", "w", "ma", "per"];
const record = (values: unknown[]) => ({
  object: { des: "433", fullname: "433 Eros (A898 PA)", kind: "an" },
  orbit: {
    equinox: "J2000",
    epoch: "2461000.5",
    elements: names.map((name, at) => ({ name, value: values[at] })),
  },
});
const EROS = ["1.458", ".2228", "10.83", "304.27", "178.93", "310.55", "643.1"];

describe("a file of a small body", () => {
  it("draws one whose orbit is an ellipse", () => {
    expect(problem(() => readSmallBody(record(EROS)))).toBeUndefined();
  });

  it("says what is wrong with one it does not draw", () => {
    expect(problem(() => JSON.parse("des,433"))).toBe("importNotSbdb");
    expect(problem(() => readSmallBody({ code: "300", list: [] }))).toBe("importNotSbdb");
    expect(problem(() => readSmallBody(null))).toBe("importNotSbdb");
    const open = EROS.with(1, "1.0002");
    expect(problem(() => readSmallBody(record(open)))).toBe("importNoEllipse");
    expect(problem(() => readSmallBody(record(EROS.slice(0, 3))))).toBe("importNoEllipse");
    expect(importProblem(new Error("size"), t)).toBe("importTooLarge");
  });

  it("says why the file could not be read", () => {
    const gone = Object.assign(new Error("gone"), { name: "NotFoundError", code: "not_found" });
    expect(importProblem(gone, t)).toBe(
      "importNotRead. It is not there. It may have been moved or removed.",
    );
  });
});
