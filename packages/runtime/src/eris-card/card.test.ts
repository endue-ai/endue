// @vitest-environment jsdom
// Her answer card (ADR 0637): an answer easier seen than said comes as a short-lived card in her card
// beside her: a title, Markdown text, a small table and a chart drawn by <desk-universal-view>.
import { afterEach, describe, expect, it, vi } from "vitest";
import { Attention, OPEN } from "../attention/state";
import { mountSaid } from "../eris/said";
import type { ShellCtx } from "../shell/context";
import { emptyState, Store } from "../shell/state";
import { CARD, mountErisCard } from "./commands";

type Run = (args?: unknown, from?: unknown) => unknown;

function desk(attention?: Attention) {
  document.body.replaceChildren();
  const commands = new Map<string, Run>();
  const specs = new Map<string, { run: Run; agent?: { readOnly?: boolean } }>();
  const ctx = {
    store: new Store(emptyState("en")),
    wall: () => Date.parse("2026-12-12T10:00:00Z"),
    attention,
    runtime: {
      commands: {
        define: (id: string, spec: { run: Run; agent?: { readOnly?: boolean } }) => {
          commands.set(id, spec.run);
          specs.set(id, spec);
          return () => commands.delete(id);
        },
        run: () => Promise.resolve(),
      },
    },
  } as unknown as ShellCtx;
  const said = mountSaid(document.body, ctx, document.createElement("div"));
  const core = { call: () => Promise.resolve({}) };
  const off = mountErisCard(ctx, core);
  const show = (args: unknown) =>
    Promise.resolve(commands.get(CARD)?.(args, { caller: "agent:eris" }));
  const her = () => document.querySelector<HTMLElement>(".eris-said");
  const card = () => document.querySelector<HTMLElement>(".eris-card");
  const shown = () => !!card() && !card()?.hidden && !her()?.hidden;
  return { said, specs, show, her, card, shown, off };
}

const rain = {
  kind: "line",
  entries: [
    { title: "Mon", group: "Seoul", value: 3 },
    { title: "Mon", group: "Busan", value: 7 },
    { title: "Tue", group: "Seoul", value: 5 },
  ],
};

afterEach(() => {
  vi.useRealTimers();
});

describe("her answer card", () => {
  it("desk.eris.card shows its title, text, table and chart in her card", async () => {
    const d = desk();
    expect(d.specs.get(CARD)?.agent?.readOnly).toBe(true);
    const answer = await d.show({
      title: "This week's rain",
      text: "Busan had **more**.",
      table: {
        columns: ["Day", "Seoul", "Busan"],
        rows: [
          ["Mon", 3, 7],
          ["Tue", 5, null],
        ],
      },
      chart: rain,
    });
    expect(answer).toEqual({ shown: true, seconds: 30 });
    expect(d.shown()).toBe(true);
    const card = d.card() as HTMLElement;
    expect(card.querySelector(".eris-card-title")?.textContent).toBe("This week's rain");
    expect(card.querySelector(".eris-card-text strong")?.textContent).toBe("more");
    const heads = [...card.querySelectorAll("th")].map((th) => th.textContent);
    expect(heads).toEqual(["Day", "Seoul", "Busan"]);
    const rows = [...card.querySelectorAll("tbody tr")].map((tr) =>
      [...tr.querySelectorAll("td")].map((td) => td.textContent),
    );
    expect(rows).toEqual([
      ["Mon", "3", "7"],
      ["Tue", "5", ""],
    ]);
    const chart = card.querySelector("desk-universal-view") as
      | (HTMLElement & { view?: unknown; data?: { entries: unknown[] } })
      | null;
    expect(chart?.view).toEqual({ type: "chart", options: { chart: "line" } });
    expect(chart?.data?.entries).toHaveLength(3);
    expect(card.querySelector(".eris-card-hint")?.textContent).toMatch(/keep/i);
  });

  it("a card with nothing to show, or a table over 8 columns, is refused with a reason", async () => {
    const d = desk();
    await expect(d.show({})).rejects.toThrow(/nothing to show/i);
    await expect(d.show({ title: "Only a title" })).rejects.toThrow(/nothing to show/i);
    const nine = Array.from({ length: 9 }, (_, i) => `c${i}`);
    await expect(d.show({ table: { columns: nine, rows: [] } })).rejects.toThrow(/8 columns/);
    await expect(d.show({ chart: { entries: [{ title: "Mon", value: "x" }] } })).rejects.toThrow(
      /value/,
    );
    await expect(d.show({ text: "Hi", seconds: 2 })).rejects.toThrow(/seconds/);
    expect(d.card()?.hidden ?? true).toBe(true);
  });

  it("it leaves after its seconds, held while pointed at or focused; Escape and Close take it away; a newer card replaces it", async () => {
    vi.useFakeTimers();
    const d = desk();
    await d.show({ text: "Hi", seconds: 5 });
    vi.advanceTimersByTime(4900);
    expect(d.shown()).toBe(true);
    vi.advanceTimersByTime(200);
    expect(d.shown()).toBe(false);

    await d.show({ text: "Held", seconds: 5 });
    const card = d.card() as HTMLElement;
    card.dispatchEvent(new Event("pointerenter"));
    vi.advanceTimersByTime(20_000);
    expect(d.shown()).toBe(true);
    card.dispatchEvent(new Event("pointerleave"));
    card.dispatchEvent(new FocusEvent("focusin"));
    vi.advanceTimersByTime(20_000);
    expect(d.shown()).toBe(true);
    card.dispatchEvent(new FocusEvent("focusout"));
    vi.advanceTimersByTime(5100);
    expect(d.shown()).toBe(false);

    await d.show({ text: "Escape" });
    d.her()?.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    expect(d.shown()).toBe(false);

    await d.show({ text: "Close" });
    d.her()?.querySelector<HTMLButtonElement>(".eris-said-close")?.click();
    expect(d.shown()).toBe(false);

    await d.show({ title: "A", text: "a" });
    await d.show({ title: "B", text: "b" });
    expect(document.querySelectorAll(".eris-card")).toHaveLength(1);
    expect(d.card()?.querySelector(".eris-card-title")?.textContent).toBe("B");
    // A new turn leaves it, so "keep that" can follow.
    d.said.began(true);
    expect(d.shown()).toBe(true);
    d.off();
  });

  it("while the screen is shared the card is not shown, and one showing goes (ADR 0632)", async () => {
    const attention = new Attention();
    const d = desk(attention);
    await d.show({ text: "Before" });
    expect(d.shown()).toBe(true);
    attention.take({ ...OPEN, active: ["sharing"], hud: false });
    expect(d.shown()).toBe(false);
    const answer = (await d.show({ text: "During" })) as { shown: boolean; why?: string };
    expect(answer.shown).toBe(false);
    expect(answer.why).toMatch(/shared/);
    expect(d.shown()).toBe(false);
    attention.take({ ...OPEN });
    expect(d.shown()).toBe(false);
    await d.show({ text: "After" });
    expect(d.shown()).toBe(true);
    d.off();
  });
});
