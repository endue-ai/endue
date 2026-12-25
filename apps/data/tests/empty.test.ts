// @vitest-environment jsdom
// The window with no file open: what the app opens, and a button, with the focus, that opens a file
// with the desk's own picker.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, expect, it, vi } from "vitest";
import { createEmpty, offerFile } from "../ui/empty.js";
import { statusOf } from "../ui/telling.js";
import { createView } from "../ui/view.js";
import { say, speak } from "./words";

speak();

const html = readFileSync(join(import.meta.dirname, "../ui/index.html"), "utf8");
const byId = (id: string) => document.getElementById(id) as HTMLElement;
/** A file that shows as its details. */
const FILE = {
  buffer: "file:~/a.x",
  path: "~/a.x",
  name: "a.x",
  size: 4,
  opened: { format: "json", label: "JSON", reason: { message: "Damaged." } },
};

beforeEach(() => {
  document.body.innerHTML = new DOMParser().parseFromString(html, "text/html").body.innerHTML;
});

it("shows what it opens and Open file while no file is open", () => {
  const view = createView(document, { validateWith: () => {} });
  expect(byId("empty").hidden).toBe(false);
  expect(byId("empty").textContent).toContain(say("empty.title"));
  expect(byId("open-file").textContent).toBe(say("empty.open"));
  view.show(FILE as never);
  expect(byId("empty").hidden).toBe(true);
  view.show(null);
  expect(byId("empty").hidden).toBe(false);
});

it("opens a file with the desk's picker, and says when it does not open", async () => {
  const run = vi.fn<(id: string) => Promise<unknown>>(async () => null);
  const status = vi.fn();
  offerFile(document, { commands: { run } } as never, status);
  byId("open-file").click();
  expect(run).toHaveBeenCalledExactlyOnceWith("desk.files.open");
  run.mockRejectedValueOnce(new Error("no app opens it"));
  byId("open-file").click();
  await vi.waitFor(() => expect(status).toHaveBeenCalledOnce());
  expect(statusOf(status.mock.calls[0]?.[0])).toEqual({
    title: say("empty.failed"),
    cause: "no app opens it",
  });
});

it("has the focus on Open file when the empty window takes the keys, and when the last file closes", () => {
  const focused = vi.spyOn(document, "hasFocus").mockReturnValue(false);
  const empty = createEmpty(document);
  window.dispatchEvent(new Event("focus"));
  expect(document.activeElement).toBe(document.body);
  focused.mockReturnValue(true);
  window.dispatchEvent(new Event("focus"));
  expect(document.activeElement).toBe(byId("open-file"));
  byId("open-file").blur();
  empty.show(false);
  window.dispatchEvent(new Event("focus"));
  empty.focus();
  expect(document.activeElement).toBe(document.body);
  empty.show(true);
  expect(document.activeElement).toBe(byId("open-file"));
  focused.mockRestore();
});

it("takes the focus the app asks for while no file is open", () => {
  createView(document, { validateWith: () => {} }).focus();
  expect(document.activeElement).toBe(byId("open-file"));
});
