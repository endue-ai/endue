import type { UniversalData } from "@endue-ai/bridge";
import { beforeEach, describe, expect, it } from "vitest";
// Before the elements: it installs the DOM they extend.
import "./test-dom";
import { defineElements } from "./index";
import { queryAll, reset } from "./test-dom";
import { LIST_ROW } from "./universal-draw";
import { OVERSCAN } from "./universal-window";

defineElements();

const many: UniversalData = {
  entries: Array.from({ length: 500 }, (_, i) => ({ id: `r${i}`, title: `Run ${i}` })),
};

beforeEach(() => reset());

describe("desk-universal-view windowing", () => {
  it("draws only the rows in view of 500", () => {
    const element = document.createElement("desk-universal-view");
    element.view = { type: "list" };
    element.data = many;
    document.body.append(element);
    const root = element.shadowRoot as unknown as Element;
    const body = queryAll(root, (el) => el.getAttribute("class") === "body")[0] as HTMLElement;
    const drawn = () =>
      queryAll(root, (el) => el.getAttribute("class") === "entry").map((el) => ({
        el,
        at: Number(el.getAttribute("aria-posinset")) - 1,
      }));
    // Ten rows in view.
    Object.assign(body, { clientHeight: LIST_ROW * 10, scrollTop: 0 });
    body.dispatchEvent(new Event("scroll"));
    const first = drawn();
    expect(first.map((row) => row.at)).toEqual(Array.from({ length: 10 + OVERSCAN }, (_, i) => i));
    expect(first[0]?.el.getAttribute("aria-setsize")).toBe("500");
    expect(element.rows).toHaveLength(500);

    // Down past the overscan: rows come in at the bottom and row 0 leaves at the top.
    Object.assign(body, { scrollTop: LIST_ROW * (OVERSCAN + 1) });
    body.dispatchEvent(new Event("scroll"));
    const second = drawn();
    expect(second.map((row) => row.at).sort((a, b) => a - b)).toEqual(
      Array.from({ length: 10 + 2 * OVERSCAN }, (_, i) => i + 1),
    );
    // The rows that stayed are the same nodes; only row 0 left.
    const kept = first.filter((row) => row.at > 0);
    for (const row of kept) expect(second.some((each) => each.el === row.el)).toBe(true);
    expect(second.some((each) => each.at === 0)).toBe(false);

    // Far down: a window as wide as before, around the rows in view.
    Object.assign(body, { scrollTop: LIST_ROW * 400 });
    body.dispatchEvent(new Event("scroll"));
    const far = drawn()
      .map((row) => row.at)
      .sort((a, b) => a - b);
    expect(far[0]).toBe(400 - OVERSCAN);
    expect(far.at(-1)).toBe(410 + OVERSCAN - 1);
  });
});
