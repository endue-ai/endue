// A workbook of many sheets in the worker: SheetJS parses the strings and styles all sheets share in
// every call, so the calls are counted.
import { expect, it, vi } from "vitest";
import { openBook, type Sheet } from "../ui/book.js";
import * as XLSX from "../ui/vendor/xlsx.mjs";

vi.mock("../ui/vendor/xlsx.mjs", async (original) => {
  const real = await original<{ parse_zip: (...args: unknown[]) => unknown }>();
  return { ...real, parse_zip: vi.fn(real.parse_zip) };
});

/** A workbook of `count` sheets, each with its own number and a string they share. */
function workbook(count: number): Uint8Array {
  const wb = XLSX.utils.book_new();
  for (let i = 0; i < count; i++)
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([["shared", i]]), `Sheet ${i + 1}`);
  return new Uint8Array(XLSX.write(wb, { type: "array", bookType: "xlsx", bookSST: true }));
}

it("parses the first sheet alone and the small ones after it together", () => {
  const bytes = workbook(20);
  const sent: Sheet[] = [];
  const book = openBook(bytes, { name: "many.xlsx", onSheet: (sheet) => sent.push(sheet) });
  expect(book.kind).toBe("sheets");
  expect(sent.map((s) => s.name)).toEqual(Array.from({ length: 20 }, (_, i) => `Sheet ${i + 1}`));
  expect(sent.map((s) => [s.text(0, 0), s.number(0, 1)])).toEqual(
    Array.from({ length: 20 }, (_, i) => ["shared", i]),
  );
  const asked = vi.mocked(XLSX.parse_zip).mock.calls.map(([, options]) => options?.sheets?.length);
  expect(asked).toEqual([undefined, 1, 19]);
});
