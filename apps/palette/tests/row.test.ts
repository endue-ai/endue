// @vitest-environment jsdom
// What a row of the palette says at a glance: the app it is or is of by its mark, an icon for what is
// no app's, nothing for an answer to a question; and at the foot what the keys do with the lit one.
import { afterEach, describe, expect, it, vi } from "vitest";
import { appsOf, drawActions, drawRow } from "../ui/row.js";
import { mount } from "./harness";

afterEach(() => vi.useRealTimers());

const NOTES = { id: "endue.notes", name: "Notes", icon: "note" };
const apps = appsOf({ apps: [NOTES, { id: "acme.todo", name: "Todo list" }, { name: "no id" }] });
const draw = (row: unknown, asked = false) =>
  drawRow(row, { index: 0, selected: true, asked, apps });
const command = (entry: object) => ({ type: "command", entry });
const mark = (el: HTMLElement) => {
  const lead = el.querySelector(".desk-finder-mark");
  const app = lead?.querySelector(".desk-app-mark");
  return app ? app.textContent || app.getAttribute("data-hue") : lead?.firstElementChild;
};
const icon = (el: HTMLElement) => (mark(el) as Element | null)?.getAttribute("name");

describe("a row's mark", () => {
  it("is the app's for the app, what is in it and what it does", () => {
    const hue = mark(
      draw(command({ id: "a", label: "Notes", hit: { kind: "app", app: NOTES.id } })),
    );
    expect(hue).toBeTruthy();
    for (const entry of [
      { id: "d", label: "Plan", hit: { kind: "document", app: NOTES.id } },
      { id: "endue.notes.new", label: "New note", provider: NOTES.id },
      { id: "endue.notes.new", label: "New note" },
    ])
      expect(mark(draw(command(entry)))).toBe(hue);
    const result = {
      id: "r",
      title: "Plan",
      actions: [{ command: "endue.notes.open", title: "Open" }],
    };
    expect(
      mark(draw({ type: "result", provider: "endue.notes.palette", group: "Notes", result })),
    ).toBe(hue);
    // An app with no icon of the set goes by its letters.
    expect(mark(draw(command({ id: "acme.todo.add", label: "Add", provider: "acme.todo" })))).toBe(
      "TL",
    );
  });

  it("is an icon for a file, a system's application, an item and the desk's own commands", () => {
    expect(icon(draw(command({ id: "f", label: "a.md", hit: { kind: "file" } })))).toBe("file");
    expect(icon(draw(command({ id: "s", label: "Mail", hit: { kind: "application" } })))).toBe(
      "box",
    );
    expect(
      icon(draw(command({ id: "desk.theme.toggle", label: "Dark mode", provider: "desk" }))),
    ).toBe("terminal");
    const item = (kind?: string) => ({
      type: "result",
      provider: "desk.palette.items",
      group: "Items",
      result: { id: "i", title: "Standup", ...(kind ? { kind } : {}), actions: [] },
    });
    expect(["event", "message", "task", "page", undefined].map((k) => icon(draw(item(k))))).toEqual(
      ["calendar", "chat", "tasks", "note", "note"],
    );
  });

  it("is not there on an answer to a question", () => {
    const row = draw(command({ id: "json", label: "JSON", detail: "one object a row" }), true);
    expect(row.querySelector(".desk-finder-mark")).toBeNull();
    expect(row.textContent).toBe("JSONone object a row");
  });

  it("reaches the palette from the names the desk gives", async () => {
    const palette = await mount({
      named: [{ id: "example", name: "Example", icon: "calendar" }],
    });
    expect(
      palette.list.querySelector('[data-id="example.alpha"] .desk-app-mark svg'),
    ).not.toBeNull();
  });
});

describe("the palette's foot", () => {
  it("says what Enter does once: a result's own word in place of the search's", async () => {
    const actions = [
      { command: "example.provider.open", title: "Open in endue" },
      { command: "example.provider.original", title: "Open the original" },
    ];
    const palette = await mount({
      commands: [],
      provider: Promise.resolve({ results: [{ id: "r", title: "Quarterly plan", actions }] }),
    });
    const hints = () => document.querySelector('[data-testid="hints"]')?.textContent;
    expect(hints()).toContain("↵ Run");
    palette.type("plan");
    await vi.advanceTimersByTimeAsync(200);
    expect(document.querySelector('[data-testid="actions"]')?.textContent).toMatch(
      /^Enter Open in endue.*Enter Open the original$/u,
    );
    expect(hints()).not.toContain("↵");
    expect(hints()).toContain("Esc Close");
  });

  it("is empty for a command", () => {
    const foot = document.createElement("div");
    drawActions(foot, command({ id: "a", label: "A" }), ["Enter"]);
    expect([foot.hidden, foot.textContent]).toEqual([true, ""]);
  });
});
