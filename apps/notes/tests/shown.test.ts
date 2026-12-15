// @vitest-environment jsdom
// Where notes lie on the page (ADR 0760): their shelf rows that show, cut where the shelf scrolls,
// and the editor while it holds one of them. jsdom lays nothing out: the boxes are given.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import { pageMarks } from "../ui/shown.js";

const html = readFileSync(join(import.meta.dirname, "../ui/index.html"), "utf8");

afterEach(() => {
  vi.restoreAllMocks();
});

it("marks the rows of the notes named and the editor holding one", () => {
  document.documentElement.innerHTML = html.replace(/<script[\s\S]*?<\/script>/g, "");
  Object.assign(window, { innerWidth: 900, innerHeight: 700 });
  const list = document.getElementById("shelf-list") as HTMLElement;
  for (const path of ["~/Notes/a.md", "~/Notes/b.md", "~/Notes/c.md"]) {
    const li = document.createElement("li");
    const row = document.createElement("button");
    row.dataset.path = path;
    li.append(row);
    list.append(li);
  }
  const editor = document.getElementById("note-text") as HTMLElement;
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
    if (this === list) return DOMRect.fromRect({ x: 0, y: 60, width: 240, height: 96 });
    if (this === editor) return DOMRect.fromRect({ x: 250, y: 60, width: 600, height: 600 });
    const at = ["~/Notes/a.md", "~/Notes/b.md", "~/Notes/c.md"].indexOf(
      (this as HTMLElement).dataset.path ?? "",
    );
    return DOMRect.fromRect({ x: 0, y: 60 + at * 48, width: 240, height: 48 });
  });
  let open: string | null = null;
  const marks = pageMarks(document, () => open);
  // c's row lies below the shelf's bottom: it is not marked.
  expect(marks("read", ["~/Notes/b.md", "~/Notes/c.md"])).toEqual({
    regions: [{ x: 0, y: 108, width: 240, height: 48, kind: "read" }],
  });
  open = "~/Notes/b.md";
  expect(marks("write", ["~/Notes/b.md"])?.regions).toEqual([
    { x: 0, y: 108, width: 240, height: 48, kind: "write" },
    { x: 250, y: 60, width: 600, height: 600, kind: "write" },
  ]);
});
