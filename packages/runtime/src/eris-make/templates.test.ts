// @vitest-environment jsdom
// The templates work with no brain at all (ADR 0806): each page, run as the desk runs it with a
// `desk` that keeps its data, does what its name says and keeps what the person did.
import { describe, expect, it } from "vitest";
import { fill, TEMPLATES, type TemplateName } from "./templates";

type Kept = Record<string, unknown>;
const AsyncFunction = Object.getPrototypeOf(async () => {}).constructor as new (
  ...args: string[]
) => (...values: unknown[]) => Promise<void>;

/** Draw the template's page into the document and run its script with a `desk` over `kept`. */
async function run(name: TemplateName, data: Kept, kept: Kept = {}, lang = "en") {
  const filled = fill(name, data, "Things", lang);
  document.body.innerHTML = filled.html;
  const desk = {
    load: async (key: string, fallback: unknown) => (key in kept ? kept[key] : fallback),
    save: async (key: string, value: unknown) => {
      kept[key] = structuredClone(value);
    },
  };
  await new AsyncFunction("desk", filled.js)(desk);
  return { kept, filled, $: (s: string) => document.querySelector(s) as HTMLElement };
}

const click = (el: Element | null) => (el as HTMLElement).click();

describe("the app templates", () => {
  it("every template names an icon of the desk's set and a window size", () => {
    for (const name of TEMPLATES) {
      const filled = fill(name, {}, "Things", "en");
      expect(filled.icon).toMatch(/^[a-z][a-z0-9-]*$/);
      expect(filled.size.width).toBeGreaterThan(200);
      expect(filled.html).not.toContain("<h1>");
    }
  });

  it("checklist: starts with her items, adds, checks off, clears what is done, and keeps it", async () => {
    const { kept, $ } = await run("checklist", { items: ["Milk", "Bread"] });
    expect(document.querySelectorAll("#items li")).toHaveLength(2);
    ($("#new") as HTMLInputElement).value = "Eggs";
    $("#form").dispatchEvent(new Event("submit", { cancelable: true }));
    expect(document.querySelectorAll("#items li")).toHaveLength(3);
    const box = document.querySelector("#items li input") as HTMLInputElement;
    box.checked = true;
    box.dispatchEvent(new Event("change"));
    expect($("#left").textContent).toBe("2 left");
    click($("#clear"));
    expect(kept.items).toEqual([
      { text: "Bread", done: false },
      { text: "Eggs", done: false },
    ]);
    // What was kept comes back the next time the page opens.
    await run("checklist", { items: ["Milk"] }, kept);
    expect([...document.querySelectorAll("#items li span")].map((s) => s.textContent)).toEqual([
      "Bread",
      "Eggs",
    ]);
  });

  it("checklist speaks the desk's language", async () => {
    const { $ } = await run("checklist", {}, {}, "ko");
    expect($("#clear").textContent).toBe("완료한 것 지우기");
    expect($("#left").textContent).toBe("남은 일 0개");
  });

  it("counter, notes, table and timer keep what the person did", async () => {
    const counter = await run("counter", { counters: ["Cups", "Pages"] });
    click(document.querySelectorAll("#counts .desk-btn-primary")[1] ?? null);
    expect(counter.kept.counts).toEqual({ Cups: 0, Pages: 1 });

    const notes = await run("notes", { text: "hello" });
    expect((notes.$("#text") as HTMLTextAreaElement).value).toBe("hello");

    const table = await run("table", { columns: ["Item", "Cost"], rows: [["Tea", "3"]] });
    click(table.$("#add"));
    expect(table.kept.rows).toEqual([
      ["Tea", "3"],
      ["", ""],
    ]);
    expect(document.querySelectorAll("#head th")).toHaveLength(3);

    const timer = await run("timer", { minutes: 5 });
    expect(timer.$("#face").textContent).toBe("05:00");
  });

  it("chart draws her entries as bars on the chart colours", async () => {
    const original = SVGElement.prototype.getBoundingClientRect;
    SVGElement.prototype.getBoundingClientRect = () => ({ width: 400, height: 200 }) as DOMRect;
    (globalThis as { ResizeObserver?: unknown }).ResizeObserver ??= class {
      observe() {}
    };
    try {
      await run("chart", {
        entries: [
          { label: "Mon", value: 3 },
          { label: "Tue", value: 5 },
        ],
      });
      expect(document.querySelectorAll("#chart rect.bar")).toHaveLength(2);
      expect([...document.querySelectorAll("#chart text")].map((t) => t.textContent)).toContain(
        "Tue",
      );
    } finally {
      SVGElement.prototype.getBoundingClientRect = original;
    }
  });
});
