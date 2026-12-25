// @vitest-environment jsdom
// The templates work with no brain at all (ADR 0807): each page, run as the desk runs it with a
// `desk` that keeps its data, does what its name says and keeps what the person did.
import { describe, expect, it } from "vitest";
import { fill, TEMPLATES, type TemplateName } from "./templates";

type Kept = Record<string, unknown>;
type Handler = (
  value: unknown,
  change: { by?: string; touched: Array<number | string> },
) => unknown;
const AsyncFunction = Object.getPrototypeOf(async () => {}).constructor as new (
  ...args: string[]
) => (...values: unknown[]) => Promise<void>;

/** Draw the template's page into the document and run its script with a `desk` over `kept`. */
async function run(name: TemplateName, data: Kept, kept: Kept = {}, lang = "en") {
  const filled = fill(name, data, "Things", lang);
  document.body.innerHTML = filled.html;
  const watching: Record<string, Handler> = {};
  const lit: Array<[string, boolean]> = [];
  const desk = {
    watch: (key: string, handler: Handler) => {
      watching[key] = handler;
    },
    light: (el: Element | undefined, _: string, fresh = false) => {
      if (el) lit.push([el.textContent ?? "", fresh]);
    },
    load: async (key: string, fallback: unknown) => (key in kept ? kept[key] : fallback),
    save: async (key: string, value: unknown) => {
      kept[key] = structuredClone(value);
    },
  };
  await new AsyncFunction("desk", filled.js)(desk);
  /** What a friend changed comes in, as the desk hands it over (page-together.ts). */
  const theirs = (key: string, value: unknown, touched: Array<number | string>, by = "민지") =>
    watching[key]?.(structuredClone(value), { by, touched });
  const $ = (s: string) => document.querySelector(s) as HTMLElement;
  return { kept, filled, $, theirs, lit };
}

const click = (el: Element | null) => (el as HTMLElement).click();

describe("the app templates", () => {
  it("every template names an icon of the desk's set and a window size", () => {
    for (const name of TEMPLATES) {
      const filled = fill(name, {}, "Things", "en");
      expect(filled.icon).toMatch(/^[a-z][a-z0-9-]*$/);
      expect(filled.size.width).toBeGreaterThan(200);
      // The window's title bar names the app; only the checklist is a sheet with its name on top.
      expect(filled.html.includes("<h1>Things</h1>")).toBe(name === "checklist");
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
    expect(
      [...document.querySelectorAll("#items .desk-tick-text")].map((s) => s.textContent),
    ).toEqual(["Bread", "Eggs"]);
  });

  it("checklist: ticking a box keeps it, and the box the person is on is still there", async () => {
    const { kept, $ } = await run("checklist", { items: ["Milk", "Bread"] });
    const [, box] = document.querySelectorAll<HTMLInputElement>("#items .desk-check");
    box?.click();
    expect(kept.items).toEqual([
      { text: "Milk", done: false },
      { text: "Bread", done: true },
    ]);
    expect($("#left").textContent).toBe("1 left");
    expect(box?.isConnected).toBe(true);
  });

  it("checklist: its name and what its field says are text, however they are written", async () => {
    const { $ } = await run("checklist", { hint: ' 살 것 "더하기" <b>' }, {}, "ko");
    expect($("#new").getAttribute("placeholder")).toBe('살 것 "더하기" <b>');
    expect($("#new").getAttribute("aria-label")).toBe('살 것 "더하기" <b>');
    const named = fill("checklist", { hint: "가".repeat(80) }, "<i>장보기</i>", "ko");
    expect(named.html).toContain("<h1>&lt;i&gt;장보기&lt;/i&gt;</h1>");
    expect(named.html).toContain(`placeholder="${"가".repeat(60)}"`);
    for (const hint of [undefined, "", "  ", 3, ["x"]])
      expect(fill("checklist", { hint }, "x", "ko").html).toContain('placeholder="새 할 일"');
  });

  it("checklist speaks the desk's language", async () => {
    const { $ } = await run("checklist", {}, {}, "ko");
    expect($("#clear").textContent).toBe("완료한 것 지우기");
    expect($("#left").textContent).toBe("남은 일 0개");
  });

  it("counter, notes, table and timer keep what the person did", async () => {
    const counter = await run("counter", { counters: ["Cups", "Pages"] });
    const presses = document.querySelectorAll<HTMLElement>("#counts .desk-stepper button");
    expect([...presses].map((press) => press.getAttribute("aria-label"))).toEqual([
      ...["Less", "More"],
      ...["Less", "More"],
    ]);
    click(presses[3] ?? null);
    click(presses[3] ?? null);
    click(presses[0] ?? null);
    expect(counter.kept.counts).toEqual({ Cups: -1, Pages: 2 });
    const said = () =>
      [...document.querySelectorAll("#counts output")].map((count) => count.textContent);
    expect(said()).toEqual(["-1", "2"]);
    // The press it was is still there to press again, by the keys too.
    expect(presses[3]?.isConnected).toBe(true);
    await run("counter", { counters: ["Cups", "Pages"] }, counter.kept);
    expect(said()).toEqual(["-1", "2"]);
    click(document.querySelector("#reset"));
    expect(said()).toEqual(["0", "0"]);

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

  it("chart is the desk's own chart, with what she said of it", async () => {
    type Chart = HTMLElement & { view: unknown; data: unknown };
    const chart = () => document.querySelector("#chart") as Chart;
    const entries = [
      { label: "Mon", value: 3 },
      { label: "Tue", value: 5 },
    ];
    await run("chart", { entries, unit: "mm", source: "KMA <09:00>", highlight: "Tue" });
    expect(chart().localName).toBe("desk-universal-view");
    expect(chart().view).toEqual({ type: "chart", options: { chart: "bar" } });
    expect(chart().data).toEqual({
      entries: [
        { title: "Mon", value: 3 },
        { title: "Tue", value: 5 },
      ],
    });
    expect([chart().getAttribute("unit"), chart().getAttribute("highlight")]).toEqual(["mm", "1"]);
    expect(document.querySelector(".desk-source")?.textContent).toBe("KMA <09:00>");
    // Nothing said, and a label that is no entry's: neither is there.
    await run("chart", { kind: "line", entries, highlight: "Sun" });
    expect(chart().view).toEqual({ type: "chart", options: { chart: "line" } });
    expect(chart().hasAttribute("unit") || chart().hasAttribute("highlight")).toBe(false);
    // What she gave that is no entry is no value either.
    await run("chart", { entries: "none", unit: '" onload="x' });
    expect(chart().data).toEqual({ entries: [] });
    expect(chart().getAttributeNames()).toEqual(["id", "type", "unit"]);
  });

  const row = (text: string, done = false) => ({ text, done });
  const all = (selector: string) =>
    [...document.querySelectorAll(selector)].map((el) => el.textContent);

  it("checklist, used together: lights what a friend changed, with their name, till the person does", async () => {
    const list = await run("checklist", { items: ["우유", "달걀 한 판", "대파"] }, {}, "ko");
    const field = list.$("#new") as HTMLInputElement;
    field.value = "귤 한";
    field.focus();
    const theirs = [row("우유", true), row("달걀 한 판"), row("대파"), row("귤 한 봉지")];
    list.theirs("items", theirs, [0, 3]);
    expect(all("#items .desk-tick-text")).toEqual(["우유", "달걀 한 판", "대파", "귤 한 봉지"]);
    expect(all("#items .desk-by")).toEqual(["민지", "민지"]);
    expect(list.lit).toEqual([
      ["우유민지", false],
      ["귤 한 봉지민지", true],
    ]);
    // What the person types stays, and nothing of the friend's is saved as theirs.
    expect([field.value, document.activeElement]).toEqual(["귤 한", field]);
    expect(list.kept.items).toBeUndefined();
    document.querySelector<HTMLInputElement>("#items input")?.click();
    expect(all("#items .desk-by")).toEqual(["민지"]);
    expect(list.kept.items).toEqual([row("우유"), ...theirs.slice(1)]);
    // The row the person is on is still under them when one before it goes.
    document.querySelectorAll<HTMLInputElement>("#items input")[2]?.focus();
    list.theirs("items", theirs.slice(1), []);
    expect(document.activeElement?.closest("li")?.textContent).toBe("대파");
    // Another window of the person's own: no name, no light.
    const before = list.lit.length;
    list.theirs("items", [row("두부")], [0], "");
    expect([all("#items .desk-by"), list.lit.length]).toEqual([[], before]);
  });

  it("checklist, used together: lights what the person changed too, and only then", async () => {
    const list = await run("checklist", { items: ["우유", "대파"] }, {}, "ko");
    const box = (at: number) => document.querySelectorAll<HTMLInputElement>("#items input")[at];
    box(0)?.click();
    expect(list.lit).toEqual([]);
    list.$("[data-desk-together]").textContent = "하늘 · 민지 함께 쓰는 중";
    box(1)?.click();
    (list.$("#new") as HTMLInputElement).value = "귤";
    list.$("#form").dispatchEvent(new Event("submit", { cancelable: true }));
    expect(list.lit).toEqual([
      ["대파", false],
      ["귤", true],
    ]);
    expect(all("#items .desk-by")).toEqual([]);
  });

  it("notes, used together: the caret stays where it was in the words", async () => {
    const notes = await run("notes", { text: "우유\n대파\n" });
    const area = notes.$("#text") as HTMLTextAreaElement;
    area.setSelectionRange(3, 5);
    notes.theirs("text", "달걀\n우유\n대파\n두부\n", []);
    expect(area.value).toBe("달걀\n우유\n대파\n두부\n");
    expect([area.selectionStart, area.selectionEnd]).toEqual([6, 8]);
    notes.theirs("text", "", []);
    expect([area.value, area.selectionStart]).toEqual(["", 0]);
  });

  it("notes, used together: what is typed and not kept yet is kept first", async () => {
    const notes = await run("notes", { text: "우유" });
    const area = notes.$("#text") as HTMLTextAreaElement;
    area.value = "우유\n대파";
    area.dispatchEvent(new Event("input"));
    notes.theirs("text", "달걀\n우유", []);
    expect([notes.kept.text, area.value]).toEqual(["우유\n대파", "우유\n대파"]);
    // Put together by the desk, it comes back.
    notes.theirs("text", "달걀\n우유\n대파", []);
    expect(area.value).toBe("달걀\n우유\n대파");
  });

  it("counter, timer and table, used together, show the friend's", async () => {
    const counter = await run("counter", { counters: ["Cups", "Pages"] });
    counter.theirs("counts", { Pages: 4 }, ["Pages"]);
    expect(all("#counts output")).toEqual(["0", "4"]);
    expect(counter.lit).toEqual([["Pages4", false]]);

    const timer = await run("timer", { minutes: 5 });
    timer.theirs("minutes", 10, []);
    expect(timer.$("#face").textContent).toBe("10:00");
    click(timer.$("#go"));
    timer.theirs("minutes", 20, []);
    expect(timer.$("#face").textContent).toBe("10:00");
    click(timer.$("#go"));

    const table = await run("table", { columns: ["Item", "Cost"], rows: [["Tea", "3"]] });
    const cell = document.querySelector<HTMLElement>("#rows td");
    cell?.focus();
    const milk = ["Milk", "2"];
    table.theirs("rows", [milk, ["Tea", "3"]], [0]);
    expect(all("#rows td")).toEqual(["Milk", "2", "", "Tea", "3", ""]);
    expect(all("#sum td").slice(0, 2)).toEqual(["Total", "5"]);
    expect(table.lit).toEqual([["Milk2", false]]);
  });
});
