// @vitest-environment jsdom
import "./english";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Row } from "../ui/tree.js";
import { createView } from "../ui/view.js";
import { Failure } from "../ui/words.js";

const html = readFileSync(join(import.meta.dirname, "../ui/index.html"), "utf8");
const row: Row = {
  id: "/a.html",
  path: "/a.html",
  name: "a.html",
  kind: "file",
  depth: 1,
  root: "/",
  hidden: false,
  size: 20,
};
let actions: Parameters<typeof createView>[1];
let view: ReturnType<typeof createView>;
beforeEach(() => {
  document.documentElement.innerHTML = html
    .replace(/^<!doctype html>\s*<html[^>]*>/i, "")
    .replace(/<\/html>\s*$/, "");
  actions = {
    select: vi.fn(),
    activate: vi.fn(),
    key: vi.fn(),
    type: vi.fn(() => false),
    addFolder: vi.fn(),
    newFile: vi.fn(),
    refresh: vi.fn(),
    toggleHidden: vi.fn(),
    togglePreview: vi.fn(),
  };
  view = createView(document, actions);
  view.tree([row], row.id);
  view.focus(row.id);
});
const item = () => document.querySelector<HTMLElement>("[role=treeitem]") as HTMLElement;
const show = (model: unknown) =>
  (view as unknown as { preview(value: unknown): void }).preview(model);

describe("Explorer quick preview controls", () => {
  it("the preview button runs its own toggle action", () => {
    document.querySelector<HTMLButtonElement>("#toggle-preview")?.click();
    expect(actions.togglePreview).toHaveBeenCalledOnce();
    expect(actions.key).not.toHaveBeenCalled();
  });

  it("gives every row its full path as a title", () => {
    const rows: Row[] = [
      { ...row, id: "/", path: "/", name: "/", kind: "dir", depth: 0 },
      { ...row, id: "/long/folder", path: "/long/folder", name: "folder", kind: "dir" },
      { ...row, id: "/long/file", path: "/long/file", name: "file", size: 12345 },
      { ...row, id: "/long/link", path: "/long/link", name: "link", kind: "symlink" },
      { ...row, id: "more:/long", path: "/long", name: "2 more", kind: "more" },
    ];
    view.tree(rows, null);
    expect(
      [...document.querySelectorAll<HTMLElement>("[role=treeitem]")].map((item) => item.title),
    ).toEqual(rows.map((entry) => entry.path));
  });

  it("uses the tree size format in the preview", () => {
    view.tree([{ ...row, size: 12345 }], row.id);
    expect(item().textContent).toContain("12 KB");
    show({ ...row, size: 12345, kind: "details" });
    expect(document.querySelector("#preview-detail")?.textContent).toContain("12 KB");
  });

  it("one click selects and opens a file, and a double click does not open it again", () => {
    const original = item();
    item().click();
    view.selection(row.id);
    expect(item()).toBe(original);
    expect(actions.select).toHaveBeenCalledWith(row.id);
    expect(actions.activate).toHaveBeenCalledExactlyOnceWith(row.id);
    item().dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 2 }));
    item().dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
    expect(actions.activate).toHaveBeenCalledExactlyOnceWith(row.id);
  });

  it("shows safe text, a labeled region, open/close controls and keeps tree focus", () => {
    const text = '<img src=x onerror="alert(1)"><script>bad()</script>';
    show({ ...row, kind: "text", text, truncated: true });
    const preview = document.querySelector<HTMLElement>("#preview");
    expect(preview?.hidden).toBe(false);
    expect(preview?.getAttribute("aria-labelledby")).toBe("preview-title");
    expect(preview?.textContent).toContain(text);
    expect(preview?.querySelector("img,script")).toBeNull();
    expect(preview?.textContent).toMatch(/first 64 KiB/i);
    expect(document.activeElement).toBe(item());
    document.querySelector<HTMLButtonElement>("#preview-open")?.click();
    expect(actions.activate).toHaveBeenCalledWith(row.id);
    document.querySelector<HTMLButtonElement>("#preview-close")?.click();
    expect(actions.key).toHaveBeenCalledWith("Escape");
  });

  it("brings the selected row into sight above the preview each time it shows", () => {
    const into = vi.fn();
    item().scrollIntoView = into;
    show({ ...row, kind: "loading" });
    show({ ...row, kind: "text", text: "a" });
    expect(into.mock.calls).toEqual([[{ block: "nearest" }], [{ block: "nearest" }]]);
    show(null);
    expect(into).toHaveBeenCalledTimes(2);
  });

  it("loading and failure are visible, and Escape passes through when preview is closed", () => {
    show({ ...row, kind: "loading" });
    expect(document.querySelector("#preview")?.getAttribute("aria-busy")).toBe("true");
    expect(document.querySelector("#preview")?.textContent).toContain("Loading");
    const retry = vi.fn();
    const refused = Object.assign(new Error("EACCES"), { code: "permission_denied" });
    const reason = new Failure("fs.failed.read", { path: row.path }, "Could not read it.", refused);
    show({ ...row, kind: "error", reason, retry });
    const failed = document.querySelector("#preview .desk-error-panel");
    expect(failed?.textContent).toContain("Permission to do this has not been given.");
    failed?.querySelector<HTMLButtonElement>(".desk-error-actions button")?.click();
    expect(retry).toHaveBeenCalledOnce();
    const escapeKey = new KeyboardEvent("keydown", {
      key: "Escape",
      bubbles: true,
      cancelable: true,
    });
    item().dispatchEvent(escapeKey);
    expect(escapeKey.defaultPrevented).toBe(true);
    expect(actions.key).toHaveBeenCalledWith("Escape");
    show(null);
    const next = new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true });
    item().dispatchEvent(next);
    expect(next.defaultPrevented).toBe(false);
  });
});
