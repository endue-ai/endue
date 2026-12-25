// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { pageNumbers, treeKeys } from "./browse";

describe("the pages of a long list", () => {
  it("are the first, the last and those beside the one that shows", () => {
    expect(pageNumbers(7, 24)).toEqual([1, null, 6, 7, 8, null, 24]);
    expect(pageNumbers(1, 24)).toEqual([1, 2, null, 24]);
    expect(pageNumbers(24, 24)).toEqual([1, null, 23, 24]);
  });

  it("leave out no page alone: its number takes the gap's room", () => {
    expect(pageNumbers(4, 10)).toEqual([1, 2, 3, 4, 5, null, 10]);
    expect(pageNumbers(3, 5)).toEqual([1, 2, 3, 4, 5]);
  });

  it("are one for a list of one, and hold to the list when a page is out of it", () => {
    expect(pageNumbers(1, 1)).toEqual([1]);
    expect(pageNumbers(9, 3)).toEqual([1, 2, 3]);
    expect(pageNumbers(0, 3)).toEqual([1, 2, 3]);
    expect(pageNumbers(Number.NaN, 2)).toEqual([1, 2]);
    expect(pageNumbers(1, 0)).toEqual([]);
  });
});

describe("the keys of a tree", () => {
  type Row = { name: string; level: number; open?: boolean; chosen?: boolean };
  const FOLDERS: Row[] = [
    { name: "apps", level: 1, open: false },
    { name: "packages", level: 1, open: true },
    { name: "runtime", level: 2 },
    { name: "ui", level: 2, open: false },
    { name: "README.md", level: 1 },
  ];
  let tree: HTMLElement;
  const pressed = vi.fn();
  /** Draws the rows again from nothing, as a page does after every press. */
  const draw = (rows: Row[]) =>
    tree.replaceChildren(
      ...rows.map(({ name, level, open, chosen }) => {
        const row = document.createElement("div");
        row.setAttribute("role", "treeitem");
        row.setAttribute("aria-level", String(level));
        if (open !== undefined) row.setAttribute("aria-expanded", String(open));
        if (chosen !== undefined) row.setAttribute("aria-selected", String(chosen));
        row.innerHTML =
          '<span class="desk-tree-twisty"></span><span class="desk-tree-name"></span>';
        (row.lastElementChild as HTMLElement).textContent = name;
        row.addEventListener("click", () => {
          pressed(name);
          if (open === undefined) return;
          draw(rows.map((one) => (one.name === name ? { ...one, open: !open } : one)));
        });
        return row;
      }),
    );
  const at = () => document.activeElement?.querySelector(".desk-tree-name")?.textContent;
  const press = (...keys: string[]) => {
    for (const key of keys)
      document.activeElement?.dispatchEvent(
        new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }),
      );
  };
  const reached = () =>
    [...tree.children]
      .filter((row) => (row as HTMLElement).tabIndex === 0)
      .map((r) => r.textContent);
  /** The page's redraw is seen when the script that drew it ends. */
  const drawn = () => new Promise((done) => setTimeout(done));

  beforeEach(() => {
    pressed.mockClear();
    document.body.innerHTML = '<input id="filter"><div role="tree"></div>';
    tree = document.querySelector('[role="tree"]') as HTMLElement;
    draw(FOLDERS);
    treeKeys(tree);
    (tree.firstElementChild as HTMLElement).focus();
  });

  it("Tab reaches one row, and the arrows and the ends go through them all", () => {
    expect(reached()).toEqual(["apps"]);
    press("ArrowDown", "ArrowDown");
    expect(at()).toBe("runtime");
    expect(reached()).toEqual(["runtime"]);
    press("End");
    expect(at()).toBe("README.md");
    press("ArrowDown");
    expect(at()).toBe("README.md");
    press("Home", "ArrowUp");
    expect(at()).toBe("apps");
    expect(pressed).not.toHaveBeenCalled();
  });

  it("Right opens a row and then goes into it; Left closes it, or goes to the one it is under", async () => {
    press("ArrowRight");
    await drawn();
    expect(pressed.mock.calls).toEqual([["apps"]]);
    // The rows are new ones: the focus is on the one in the place of the last.
    expect(at()).toBe("apps");
    // Nothing is drawn under it, so there is nowhere to go.
    press("ArrowRight");
    expect(at()).toBe("apps");
    press("ArrowDown", "ArrowRight");
    expect(at()).toBe("runtime");
    press("ArrowLeft");
    expect(at()).toBe("packages");
    press("ArrowLeft");
    await drawn();
    expect(pressed.mock.calls).toEqual([["apps"], ["packages"]]);
    press("ArrowLeft");
    expect(at()).toBe("packages");
  });

  it("Enter and Space press a row, and letters go to the next that begins with them", () => {
    press("ArrowDown", "ArrowDown", "Enter", " ");
    expect(pressed.mock.calls).toEqual([["runtime"], ["runtime"]]);
    vi.useFakeTimers();
    press("R");
    expect(at()).toBe("README.md");
    press("u");
    expect(at()).toBe("runtime");
    vi.advanceTimersByTime(1000);
    press("p", "a");
    expect(at()).toBe("packages");
    vi.advanceTimersByTime(1000);
    press("z");
    expect(at()).toBe("packages");
    vi.useRealTimers();
  });

  it("takes no focus from a field when the rows are drawn again, nor the keys of one in a row", async () => {
    const field = document.getElementById("filter") as HTMLInputElement;
    // At once, as a press on a row that opens a panel with a field does.
    field.focus();
    draw(FOLDERS.slice(0, 1));
    await drawn();
    expect(document.activeElement).toBe(field);
    expect(reached()).toEqual(["apps"]);
    const name = document.createElement("input");
    tree.firstElementChild?.append(name);
    name.focus();
    const event = new KeyboardEvent("keydown", { key: " ", bubbles: true, cancelable: true });
    name.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(false);
    expect(pressed).not.toHaveBeenCalled();
  });

  it("Tab comes back to the chosen row", async () => {
    (document.activeElement as HTMLElement).blur();
    await drawn();
    draw(FOLDERS.map((row) => ({ ...row, chosen: row.name === "ui" })));
    await drawn();
    expect(reached()).toEqual(["ui"]);
  });

  it("leaves the desk its chords, and an empty tree alone", async () => {
    const chord = new KeyboardEvent("keydown", { key: "p", metaKey: true, cancelable: true });
    document.activeElement?.dispatchEvent(chord);
    expect(chord.defaultPrevented).toBe(false);
    draw([]);
    await drawn();
    draw(FOLDERS);
    await drawn();
    expect(reached()).toEqual(["apps"]);
  });
});
