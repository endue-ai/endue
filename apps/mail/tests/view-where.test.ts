// @vitest-environment jsdom
// Where an answer lies on the mail page (ADR 0760): the rows the list shows, cut where the list
// scrolls them away, and the composer while it is open.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import type { Row } from "../ui/present.js";
import { createView } from "../ui/view.js";
import { say } from "./say";

const html = readFileSync(join(import.meta.dirname, "../ui/index.html"), "utf8");
const rowModel = (id: string): Row => ({
  id,
  title: id,
  people: "Mina",
  time: "2026-10-30T08:12:00+09:00",
  snippet: "",
  unread: 0,
  flagged: false,
  count: 1,
  draft: false,
  attachments: false,
  invitation: false,
});

afterEach(() => {
  vi.restoreAllMocks();
});

it("marks the rows that show in the list, and the open composer", () => {
  document.documentElement.innerHTML = html.replace(/<script[\s\S]*?<\/script>/g, "");
  Object.assign(window, { innerWidth: 800, innerHeight: 600 });
  const actions = new Proxy({}, { get: () => vi.fn() });
  const view = createView(document, actions as never, { t: say, language: () => "en" });
  view.list(["a", "b", "c", "d"].map(rowModel), null, { more: false, loading: false, empty: "" });
  // The list shows 192 pixels from y 48: rows 64 high, so d is scrolled out of it.
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
    const el = this as HTMLElement;
    if (el.id === "list") return DOMRect.fromRect({ x: 0, y: 48, width: 320, height: 192 });
    if (el.id === "composer") return DOMRect.fromRect({ x: 320, y: 0, width: 480, height: 600 });
    const at = [...(el.parentElement?.children ?? [])].indexOf(el);
    return DOMRect.fromRect({ x: 0, y: 48 + at * 64, width: 320, height: 64 });
  });
  expect(view.where("read", { threads: ["b", "d", "gone"] })).toEqual({
    regions: [{ x: 0, y: 112, width: 320, height: 64, kind: "read" }],
  });
  expect(view.where("write", { composer: true })).toBeUndefined();
  view.composer({ id: "d1", to: "", cc: "", bcc: "", subject: "Plans", body: "" } as never, []);
  expect(view.where("write", { threads: ["c"], composer: true })).toEqual({
    regions: [
      { x: 0, y: 176, width: 320, height: 64, kind: "write" },
      { x: 320, y: 0, width: 480, height: 600, kind: "write" },
    ],
  });
});
