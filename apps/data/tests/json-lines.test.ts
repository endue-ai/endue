// A large JSON Lines file: one parser for all its lines, and a tree that does not make a row for
// every line again each time one of them opens.
import { expect, it } from "vitest";
import { parseJsonLines } from "../ui/parse/jsonl.js";
import { childrenOf, plainOf } from "../ui/tree.js";
import { workerTree } from "../ui/worker-tree.js";

const LINES = 5000;
const text = Array.from({ length: LINES }, (_, i) =>
  i === 7 ? '{"id": [7,' : `{"id": ${i}, "in": {"list": [${i}, {"password": "p${i}"}]}}`,
).join("\n");

it("keeps one parser for the file, and every line still opens", () => {
  const doc = parseJsonLines(text);
  expect(doc.roots).toHaveLength(LINES);
  expect(new Set(doc.roots.flatMap((root) => root.lazy ?? [])).size).toBe(1);
  // Opened out of order, the ones after a line that does not parse too.
  for (const i of [LINES - 1, 8, 0, 2500])
    expect(plainOf(doc.roots[i] as never)).toEqual({
      id: i,
      in: { list: [i, { password: `p${i}` }] },
    });
  expect(doc.roots[7]).toMatchObject({ kind: "string", line: 8 });
  expect(doc.errors).toMatchObject([{ line: 8 }]);
  expect(doc.secretRanges?.length).toBe(LINES - 1);
  expect(text.slice(...(doc.secretRanges?.at(-1) ?? []))).toBe(`"p${LINES - 1}"`);
});

/** How the worker calls a line's row; the page words it. */
const LINE = (line: number) => ({ id: "tree.line", params: { line } });

it("opening a line makes that line's rows, not a row for every line again", () => {
  const doc = parseJsonLines(text);
  let read = 0;
  for (const root of doc.roots) {
    const { line } = root;
    Object.defineProperty(root, "line", {
      get: () => {
        read++;
        return line;
      },
    });
  }
  const tree = workerTree(doc, (_chain: unknown, key: string) => ({ key }), undefined);
  const act = (args: { action: string; key?: string; path?: number[] }) => tree.act(args as never);
  expect(tree.summary()).toMatchObject({ count: LINES, index: 0, selected: { label: LINE(1) } });
  read = 0;
  expect(act({ action: "toggle", key: "4000" })).toMatchObject({
    count: LINES + 2,
    index: 4000,
    selected: { key: "4000", expanded: true },
  });
  expect(tree.rows(4000, 4).items.map((row: { label: unknown }) => row.label)).toEqual([
    LINE(4001),
    "id",
    "in",
    LINE(4002),
  ]);
  // A row further down keeps its selection as rows above it open and close.
  act({ action: "select", key: "4500" });
  expect(tree.summary().index).toBe(4502);
  expect(act({ action: "toggle", key: "4000" })).toMatchObject({ count: LINES, index: 4000 });
  expect(act({ action: "reveal", path: [10, 1, 0] })).toMatchObject({
    index: 13,
    selected: { key: "10/1/0" },
  });
  expect(act({ action: "ArrowDown" })).toMatchObject({ index: 14, selected: { key: "11" } });
  expect(act({ action: "collapse" })).toMatchObject({ count: LINES, index: 11 });
  expect(read).toBe(0);
  expect(childrenOf(doc.roots[10] as never)).toHaveLength(2);
});
