// @vitest-environment jsdom
// The grid's selection reads only the rows it is asked for: a copied cell of a result of many rows,
// or an agent asking what is selected, makes no copy of the others.
import { expect, it } from "vitest";
import { createGrid } from "../ui/view-grid.js";

const ROWS = 5000;

function setup() {
  document.body.innerHTML = `<div id="results"><div id="result"></div></div>`;
  const read = new Set<number>();
  const rows = Array.from({ length: ROWS }, (_, i) => [String(i), `name ${i}`]);
  const counted = new Proxy(rows, {
    get(target, key, self) {
      if (typeof key === "string" && /^\d+$/u.test(key)) read.add(Number(key));
      return Reflect.get(target, key, self);
    },
  });
  const set = { columns: ["id", "name"], rows: counted, truncated: false };
  const grid = createGrid(document, document.getElementById("result") as HTMLElement, () => {});
  grid.render({ label: "Result", kind: "rows", statement: 0, set }, true, {
    edit: null,
    server: false,
    key: "result:c:1:0",
  });
  const el = document.querySelector("[role=grid]") as HTMLElement;
  el.focus();
  const key = (name: string, options: KeyboardEventInit = {}) =>
    el.dispatchEvent(new KeyboardEvent("keydown", { key: name, bubbles: true, ...options }));
  return { grid, read, key };
}

function copied() {
  let text = "";
  const event = new Event("copy", { bubbles: true, cancelable: true });
  const setData = (type: string, value: string) => {
    if (type === "text/plain") text = value;
  };
  Object.defineProperty(event, "clipboardData", { value: { setData } });
  document.dispatchEvent(event);
  return text;
}

it("a copy reads the cell's row or the block's, and what is selected none", () => {
  const { grid, read, key } = setup();
  key("ArrowDown");
  read.clear();
  expect(copied()).toBe("1");
  expect([...read]).toEqual([1]);
  key("ArrowDown", { shiftKey: true });
  key("ArrowRight", { shiftKey: true });
  read.clear();
  const picked = grid.selection();
  expect(picked).toMatchObject({ rows: [1, 2], columns: [0, 1], visible: [0, 1] });
  expect(read.size).toBe(0);
  expect(copied()).toBe("1\tname 1\n2\tname 2");
  expect([...read]).toEqual([1, 2]);
  expect(picked?.row(ROWS - 1)).toEqual([String(ROWS - 1), `name ${ROWS - 1}`]);
  expect(picked?.row(ROWS)).toBeUndefined();
  expect(picked?.sorted).toHaveLength(ROWS);
});
