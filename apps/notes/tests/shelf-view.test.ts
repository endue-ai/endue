// @vitest-environment jsdom
// The shelf's list on jsdom: rows that say the same stay, and the note on screen is marked.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it, vi } from "vitest";
import { createShelfView } from "../ui/shelf-view.js";
import { words } from "./harness";

function shelf() {
  const html = readFileSync(join(import.meta.dirname, "../ui/index.html"), "utf8");
  const page = new DOMParser().parseFromString(html, "text/html");
  const nothing = () => {};
  const actions = {
    open: nothing,
    create: nothing,
    rename: nothing,
    remove: nothing,
    filter: nothing,
  };
  const editor = page.getElementById("note-text") as HTMLElement;
  const view = createShelfView(page, actions, { text: () => "", editor }, words());
  const rows = () => [...page.querySelectorAll<HTMLElement>("#shelf-list > li > [data-path]")];
  return { page, view, rows };
}

const items = (n: number) =>
  Array.from({ length: n }, (_, i) => ({
    path: `~/Notes/${i}.md`,
    name: `${i}.md`,
    title: `Note ${i}`,
    modifiedAt: "2026-01-02T09:00:00Z",
  }));

it("keeps the rows that say the same, in the list's order", () => {
  const { page, view, rows } = shelf();
  const all = items(200);
  view.list(all, undefined, "");
  expect(rows().map((r) => r.dataset.path)).toEqual(all.map((i) => i.path));
  const made = vi.spyOn(page, "createElement");
  const buttons = () => made.mock.calls.filter(([tag]) => tag === "button").length;

  const saved = { path: "~/Notes/150.md", name: "150.md", title: "Saved" };
  const next = [saved, ...all.filter((i) => i.path !== saved.path)];
  view.list(next, undefined, "");
  expect(rows().map((r) => r.dataset.path)).toEqual(next.map((i) => i.path));
  expect(rows()[0]?.querySelector(".desk-list-title")?.textContent).toBe("Saved");
  expect(buttons()).toBe(1);

  view.list(next.slice(0, 3), undefined, "n");
  expect(rows()).toHaveLength(3);
  expect(buttons()).toBe(1);
});

it("marks the note on screen without drawing the list", () => {
  const { page, view, rows } = shelf();
  view.list(items(3), "~/Notes/0.md", "");
  const marked = () =>
    rows().flatMap((r, i) => (r.matches('[aria-current="true"][data-active]') ? [i] : []));
  expect(marked()).toEqual([0]);
  const made = vi.spyOn(page, "createElement");
  view.mark("~/Notes/2.md");
  expect(marked()).toEqual([2]);
  view.mark(undefined);
  expect(marked()).toEqual([]);
  expect(made).not.toHaveBeenCalled();
});
