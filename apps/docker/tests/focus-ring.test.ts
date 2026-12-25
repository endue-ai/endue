// The selected row is the hover surface; the focus ring shows on it only after the cursor moved by
// keys (AW-05). The list records how the cursor last moved; the sheet draws the ring from that.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { hints } from "../ui/keys.js";
import { parseContainers } from "../ui/parse-list.js";
import type { FakeNode } from "./fake-dom";
import { PS } from "./fixtures";
import { surface } from "./surface";

const css = readFileSync(join(import.meta.dirname, "../ui/list.css"), "utf8");

/** The declarations of the rule written exactly as `selector`. */
const rule = (selector: string) => {
  const at = css.indexOf(`${selector} {`);
  return at < 0 ? "" : css.slice(at, css.indexOf("}", at));
};

describe("the focus ring", () => {
  it("the focus ring follows keys, not clicks", () => {
    const { view, byId, cursor } = surface();
    const list = byId("view");
    // A window that opens shows no ring, in the list or the pane.
    expect(list.dataset.moved).toBe("pointer");
    expect(byId("pane-body").dataset.moved).toBe("pointer");
    view.show("containers", hints("containers"));
    view.list("containers", { containers: parseContainers(PS), stats: new Map(), all: true });
    const rows = () => list.all("[data-index]");
    const press = (row: FakeNode | undefined) => {
      row?.fire("pointerdown");
      row?.fire("click");
    };

    // A click: the row is the cursor's (the surface), and no ring.
    press(rows()[1]);
    expect(cursor()).toBe(rows()[1]);
    expect(list.dataset.moved).toBe("pointer");

    // ↓ and the other moving keys: the ring.
    cursor()?.key("ArrowDown");
    expect(cursor()).toBe(rows()[2]);
    expect(list.dataset.moved).toBe("keys");
    cursor()?.key("Home");
    expect(list.dataset.moved).toBe("keys");

    // A click again: the ring goes.
    press(rows()[0]);
    expect(list.dataset.moved).toBe("pointer");
    // Space marks and steps down, but it is not a move: still no ring.
    cursor()?.key(" ");
    expect(list.dataset.moved).toBe("pointer");
    cursor()?.key("ArrowLeft");
    expect(list.dataset.moved).toBe("keys");

    // The sheet: the surface marks the cursor row either way; the ring only under "keys", in the
    // ring token; a marked row keeps its bar under the ring.
    expect(rule(".row.is-cursor")).toContain("background: var(--desk-hover)");
    expect(css).not.toMatch(/\.row:focus-visible/);
    expect(rule('[data-moved="keys"] .row:focus')).toContain(
      "box-shadow: inset 0 0 0 1px var(--desk-ring)",
    );
    expect(rule('[data-moved="keys"] .row.is-marked:focus')).toMatch(
      /box-shadow:\s*inset 3px 0 0 var\(--docker-link\),\s*inset 0 0 0 1px var\(--desk-ring\)/,
    );
    expect(rule(".row.is-marked")).toContain("box-shadow: inset 3px 0 0 var(--docker-link)");
  });
});
