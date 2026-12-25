// @vitest-environment jsdom
// The shelf's list on jsdom: rows that say the same stay, and the note on screen is marked. And the
// note's toolbar: finding starts from its button or its key, wherever the person is on the page.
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
    rename: vi.fn(),
    remove: vi.fn(),
    keep: vi.fn(),
    filter: nothing,
    refresh: vi.fn(),
  };
  const preview = { note: vi.fn(), close: vi.fn() };
  let can!: (can: boolean) => void;
  const finding = {
    ready: new Promise<boolean>((resolve) => {
      can = resolve;
    }),
    open: vi.fn(),
    asks: (event: KeyboardEvent) => event.key === "f",
  };
  const view = createShelfView(page, actions, preview, finding, words());
  const rows = () => [...page.querySelectorAll<HTMLElement>("#shelf-list > li > [data-path]")];
  return { page, view, rows, actions, preview, finding, can };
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

it("does not say there are no notes when they could not be read", () => {
  const { page, view, actions } = shelf();
  const empty = page.getElementById("shelf-empty") as HTMLElement;
  const failed = page.getElementById("shelf-failed") as HTMLElement;
  view.failed(Object.assign(new Error("fs:read over ~/Notes"), { code: "permission_denied" }));
  view.list([], undefined, "");
  expect(empty.hidden).toBe(true);
  expect(failed.querySelector(".desk-error-title")?.textContent).toMatch(
    /^Your notes could not be read\. Permission to do this has not been given\./,
  );
  failed.querySelector<HTMLButtonElement>(".desk-error-actions button")?.click();
  expect(actions.refresh).toHaveBeenCalledOnce();
  view.failed(undefined);
  view.list([], undefined, "");
  expect(failed.hidden).toBe(true);
  expect(empty.textContent).toBe("No notes in ~/Notes yet.");
});

it("finds in the note from its button, once the editor can, and from the preview too", async () => {
  const { page, view, preview, finding, can } = shelf();
  const button = page.getElementById("note-find") as HTMLElement;
  view.note(true);
  expect(preview.note).toHaveBeenLastCalledWith(true);
  expect(button.hidden).toBe(true);
  can(true);
  await finding.ready;
  expect(button.hidden).toBe(false);
  button.click();
  expect(preview.close).toHaveBeenCalledOnce();
  expect(finding.open).toHaveBeenCalledOnce();
});

it("shows no button to find where the editor cannot", async () => {
  const { page, finding, can } = shelf();
  can(false);
  await finding.ready;
  expect(page.getElementById("note-find")?.hidden).toBe(true);
});

it("finds on its key from anywhere on the page, with a note open and the key still free", () => {
  const { page, view, finding } = shelf();
  const press = (key: string, more: KeyboardEventInit = {}, taken = false) => {
    const event = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...more });
    if (taken) event.preventDefault();
    page.getElementById("shelf-filter")?.dispatchEvent(event);
    return event.defaultPrevented;
  };
  view.note(false);
  expect(press("f")).toBe(false);
  view.note(true);
  expect(press("g")).toBe(false);
  expect(press("f", { isComposing: true })).toBe(false);
  press("f", {}, true);
  expect(finding.open).not.toHaveBeenCalled();
  expect(press("f")).toBe(true);
  expect(finding.open).toHaveBeenCalledOnce();
});

// The note's toolbar holds Find, Preview and More. Delete stood in it filled red, the loudest
// control on the page; it is a word in More's menu now, and red shows only once it was picked.
const pick = (page: Document, action: string) => {
  const menu = page.getElementById("note-menu") as HTMLElement;
  const item = menu.querySelector<HTMLElement>(`[data-action="${action}"]`);
  menu.dispatchEvent(new CustomEvent("desk-select", { detail: { index: 0, item } }));
};

it("has no red button and no Rename or Delete of its own: they are in More's menu", () => {
  const { page, view } = shelf();
  view.note(true);
  const tools = page.getElementById("note-tools") as HTMLElement;
  const shown = [...tools.querySelectorAll<HTMLElement>(":scope > button")].filter(
    (b) => !b.hidden,
  );
  expect(shown.map((b) => b.id)).toEqual(["note-preview", "note-more"]);
  expect(shown.some((b) => b.classList.contains("desk-btn-danger"))).toBe(false);
  expect(page.getElementById("note-rename")).toBeNull();
  expect(page.getElementById("note-delete")).toBeNull();
  const menu = page.getElementById("note-menu") as HTMLElement;
  expect([...menu.children].map((item) => (item as HTMLElement).dataset.action)).toEqual([
    "rename",
    "delete",
  ]);
  // More says what it opens, and that it has not opened it.
  const more = page.getElementById("note-more") as HTMLElement;
  expect(more.getAttribute("aria-haspopup")).toBe("menu");
  expect(more.getAttribute("aria-controls")).toBe("note-menu");
  expect(more.getAttribute("aria-expanded")).toBe("false");
});

it("Rename, picked in the menu, opens the field on the note's name; Enter renames, Escape leaves", () => {
  const { page, view, actions } = shelf();
  view.note(true);
  (page.getElementById("note-name") as HTMLElement).textContent = "회의록 2026-12-25.md";
  const naming = page.getElementById("note-naming") as HTMLFormElement;
  const field = page.getElementById("note-new-name") as HTMLInputElement;
  expect(naming.hidden).toBe(true);
  pick(page, "rename");
  expect(naming.hidden).toBe(false);
  expect(field.value).toBe("회의록 2026-12-25.md");
  field.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  expect(naming.hidden).toBe(true);
  expect(actions.rename).not.toHaveBeenCalled();
  pick(page, "rename");
  field.value = "ideas.md";
  naming.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
  expect(actions.rename).toHaveBeenCalledWith("ideas.md");
  expect(naming.hidden).toBe(true);
  expect(actions.remove).not.toHaveBeenCalled();
});

it("Delete, picked in the menu, asks to press once more on a red button that then shows", () => {
  const { page, view, actions } = shelf();
  view.note(true);
  const confirm = page.getElementById("note-confirm") as HTMLButtonElement;
  const more = page.getElementById("note-more") as HTMLElement;
  expect(confirm.hidden).toBe(true);
  pick(page, "delete");
  expect(actions.remove).toHaveBeenCalledTimes(1);
  // The shelf asks for the confirmation (shelf.js): the button shows, red, and says what it does.
  view.confirming(true);
  expect(confirm.hidden).toBe(false);
  expect(confirm.classList.contains("desk-btn-danger")).toBe(true);
  expect(confirm.dataset.t).toBe("note.confirmDelete");
  confirm.click();
  expect(actions.remove).toHaveBeenCalledTimes(2);
  // Confirmed, or its time passed: it goes.
  view.confirming(false);
  expect(confirm.hidden).toBe(true);
  expect(more.hidden).toBe(false);
});

it("Escape on the confirming press keeps the note, and no other key does anything", () => {
  const { page, view, actions } = shelf();
  view.note(true);
  pick(page, "delete");
  view.confirming(true);
  const confirm = page.getElementById("note-confirm") as HTMLButtonElement;
  for (const key of ["a", "Tab", "ArrowDown"]) {
    confirm.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
  }
  expect(actions.keep).not.toHaveBeenCalled();
  const pressed = new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true });
  confirm.dispatchEvent(pressed);
  expect(actions.keep).toHaveBeenCalledTimes(1);
  // The key is the toolbar's: it closes nothing behind it.
  expect(pressed.defaultPrevented).toBe(true);
  // Kept, the note was not deleted by the key.
  expect(actions.remove).toHaveBeenCalledTimes(1);
});

it("a pick that names nothing the toolbar knows does nothing", () => {
  const { page, view, actions } = shelf();
  view.note(true);
  const menu = page.getElementById("note-menu") as HTMLElement;
  for (const detail of [undefined, {}, { item: page.createElement("div") }]) {
    menu.dispatchEvent(new CustomEvent("desk-select", { detail }));
  }
  pick(page, "format-disk");
  expect(actions.remove).not.toHaveBeenCalled();
  expect(actions.rename).not.toHaveBeenCalled();
  expect((page.getElementById("note-naming") as HTMLElement).hidden).toBe(true);
});

it("the confirming press goes with the note", () => {
  const { page, view } = shelf();
  view.note(true);
  view.confirming(true);
  view.note(false);
  expect((page.getElementById("note-tools") as HTMLElement).hidden).toBe(true);
  view.confirming(false);
  expect((page.getElementById("note-confirm") as HTMLElement).hidden).toBe(true);
});
