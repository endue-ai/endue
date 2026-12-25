// @vitest-environment jsdom
// Her answer place (ADR 0875): answers drop from her seat, a dot each to page back through them,
// fold after their seconds unless the person points at them or acts in them, and come out to a
// window of their own when dragged by the top edge; Eris is told which she sees.
import { afterEach, describe, expect, it, vi } from "vitest";
import { Attention, OPEN } from "../attention/state";
import { useLines } from "../eris/lines";
import { CARD, mountErisCard } from "../eris-card/commands";
import { contextOf } from "../eris-context/registry";
import type { ShellCtx } from "../shell/context";
import { emptyState, Store } from "../shell/state";
import { answerHub } from "./hub";
import { mountErisAnswers, SHOW } from "./mount";

type Run = (args?: unknown, from?: unknown) => unknown;

function desk(attention?: Attention) {
  document.body.replaceChildren();
  const root = document.createElement("div");
  document.body.append(root);
  const commands = new Map<string, Run>();
  const ctx = {
    store: new Store(emptyState("en")),
    wall: () => Date.parse("2026-12-21T10:00:00Z"),
    attention,
    runtime: {
      commands: {
        define: (id: string, spec: { run: Run }) => {
          commands.set(id, spec.run);
          return () => commands.delete(id);
        },
        run: () => Promise.resolve(),
      },
    },
  } as unknown as ShellCtx;
  const offAnswers = mountErisAnswers(root, ctx);
  const offCard = mountErisCard(ctx, { call: () => Promise.resolve({}) });
  const run = (id: string, args: unknown) =>
    Promise.resolve(commands.get(id)?.(args, { caller: "agent:eris" }));
  const place = () => root.querySelector<HTMLElement>(".eris-answers");
  const open = () => !!place() && !place()?.hidden && place()?.dataset.state === "open";
  const lead = () => place()?.querySelector(".ea-body .desk-lead")?.textContent ?? null;
  const dots = () => [...root.querySelectorAll<HTMLButtonElement>(".ea-dot")];
  const press = (selector: string) => root.querySelector<HTMLElement>(selector)?.click();
  return {
    ctx,
    root,
    run,
    show: (args: unknown) => run(CARD, args),
    place,
    open,
    lead,
    dots,
    press,
    off: () => {
      offCard();
      offAnswers();
    },
  };
}

const say = (headline: string) => ({ template: "summary", data: { headline } });
const pointer = (type: string, x: number, y: number) =>
  new MouseEvent(type, { bubbles: true, button: 0, clientX: x, clientY: y });

afterEach(() => {
  vi.useRealTimers();
});

describe("her answer place", () => {
  it("a card drops into the place: a template for a quick answer, parts for a detailed one", async () => {
    const d = desk();
    expect(d.place()?.hidden).toBe(true);
    const quick = await d.show({
      title: "Savings plan",
      template: "number",
      data: {
        headline: "You save 6,000,000 won.",
        label: "In 12 months",
        value: 6000000,
        unit: "KRW",
      },
    });
    // The card says back the parts it shows, in order, for a change in place (ADR 0890).
    expect(quick).toEqual({ shown: true, answer: 1, seconds: 30, parts: ["lead", "stat"] });
    expect(d.open()).toBe(true);
    expect(d.place()?.querySelector(".ea-title")?.textContent).toBe("Savings plan");
    expect(d.lead()).toBe("You save 6,000,000 won.");
    expect(d.place()?.querySelector(".desk-number-value")?.textContent).toBe("6,000,000KRW");
    const detailed = await d.show({
      title: "Workshop day",
      blocks: [
        { type: "lead", text: "Tuesday suits most." },
        {
          type: "compare",
          items: [
            { title: "Tue", points: ["4 free"], best: true },
            { title: "Thu", points: ["2 free"] },
          ],
        },
        {
          type: "timeline",
          items: [{ title: "Free", start: "14:00", end: "16:00", kind: "free" }],
        },
      ],
    });
    expect(detailed).toEqual({
      shown: true,
      answer: 2,
      seconds: 60,
      parts: ["lead", "compare", "timeline"],
    });
    expect(d.place()?.querySelector("[data-best] .desk-option-best")?.textContent).toBe(
      "Best pick",
    );
    expect(d.place()?.querySelector(".desk-span")?.getAttribute("aria-label")).toBe(
      "14:00–16:00 Free",
    );
    expect(d.dots()).toHaveLength(2);
    await expect(d.show({ template: "poster" })).rejects.toThrow(/template is one of/);
    await expect(d.show({})).rejects.toThrow(/nothing to show/);
    d.off();
  });

  it("the dots page back through the answers, as do the arrows and ← →", async () => {
    const d = desk();
    for (const words of ["One.", "Two.", "Three."]) await d.show(say(words));
    expect(d.lead()).toBe("Three.");
    expect(d.place()?.querySelector(".ea-pos")?.textContent).toBe("3 / 3");
    d.dots()[0]?.click();
    expect(d.lead()).toBe("One.");
    expect(d.dots()[0]?.getAttribute("aria-current")).toBe("true");
    d.press(".ea-next");
    expect(d.lead()).toBe("Two.");
    d.place()?.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true }));
    expect(d.lead()).toBe("One.");
    expect(d.place()?.querySelector<HTMLButtonElement>(".ea-prev")?.disabled).toBe(true);
    // She can open it again on one of them when the person asks.
    d.press(".ea-fold");
    await d.run(SHOW, { position: 3 });
    expect(d.open()).toBe(true);
    expect(d.lead()).toBe("Three.");
    d.off();
  });

  it("it folds after its seconds unless pointed at or acted in; folded, a pill opens it again", async () => {
    vi.useFakeTimers();
    const d = desk();
    await d.show({ ...say("Quick."), seconds: 5 });
    vi.advanceTimersByTime(5000);
    expect(d.open()).toBe(false);
    expect(d.place()?.dataset.state).toBe("folded");
    expect(d.place()?.querySelector(".ea-pill-text")?.textContent).toBe("Eris's answers · 1");
    d.press(".ea-pill");
    expect(d.open()).toBe(true);
    d.place()?.dispatchEvent(new MouseEvent("pointerenter"));
    vi.advanceTimersByTime(60_000);
    expect(d.open()).toBe(true);
    d.place()?.dispatchEvent(new MouseEvent("pointerleave"));
    await d.show({
      blocks: [{ type: "checklist", items: [{ text: "Book the room" }, { text: "Send it" }] }],
      seconds: 5,
    });
    const box = d.place()?.querySelector<HTMLInputElement>(".desk-check");
    box?.click();
    vi.advanceTimersByTime(60_000);
    // Acted in once, it stays until the person folds it; Escape does.
    expect(d.open()).toBe(true);
    d.place()?.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    expect(d.open()).toBe(false);
    d.off();
  });

  it("dragged by its top edge an answer comes out to a window of its own, the same answer", async () => {
    const d = desk();
    await d.show(say("Older."));
    await d.show({ blocks: [{ type: "checklist", items: [{ text: "Pack" }, { text: "Go" }] }] });
    d.place()?.querySelector<HTMLInputElement>(".desk-check")?.click();
    const view = d.place()?.querySelector(".desk-answer");
    const head = d.place()?.querySelector(".ea-head");
    head?.dispatchEvent(pointer("pointerdown", 400, 40));
    document.dispatchEvent(pointer("pointermove", 404, 42));
    expect(d.root.querySelector(".ea-float")).toBeNull();
    document.dispatchEvent(pointer("pointermove", 420, 300));
    document.dispatchEvent(pointer("pointerup", 420, 300));
    const float = d.root.querySelector<HTMLElement>(".ea-float");
    expect(float?.classList.contains("popover")).toBe(true);
    // The very element moved, with the box the person ticked.
    expect(float?.querySelector(".desk-answer")).toBe(view);
    expect(float?.querySelector<HTMLInputElement>(".desk-check")?.checked).toBe(true);
    expect(d.lead()).toBe("Older.");
    // Out in its window, it has left the place's row of dots: one answer is left there, no row.
    expect(d.dots()).toHaveLength(1);
    expect(d.place()?.hasAttribute("data-single")).toBe(true);
    // Eris hears what the person sees: the one in the place first, then the one out.
    expect(
      contextOf(d.ctx.store)
        .answers?.()
        ?.seen.map((s) => [s.where, s.position]),
    ).toEqual([
      ["place", 1],
      ["window", 2],
    ]);
    expect(contextOf(d.ctx.store).answers?.()?.seen[1]?.did).toEqual(["ticked: Pack"]);
    float?.querySelector<HTMLElement>(".ea-float-back")?.click();
    expect(d.root.querySelector(".ea-float")).toBeNull();
    expect(d.place()?.querySelector(".desk-answer")).toBe(view);
    d.off();
  });

  it("three windows at most; a fourth sends the oldest back; Enter on the grip takes one out", async () => {
    const d = desk();
    for (const words of ["A.", "B.", "C.", "D.", "E."]) await d.show(say(words));
    for (let n = 0; n < 4; n++)
      d.place()
        ?.querySelector(".ea-grip")
        ?.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    const out = [...d.root.querySelectorAll(".ea-float .desk-lead")].map((el) => el.textContent);
    expect(out).toHaveLength(3);
    expect(out).not.toContain("E.");
    expect(d.lead()).toBe("E.");
    d.root.querySelector<HTMLElement>(".ea-float-close")?.click();
    expect(d.root.querySelectorAll(".ea-float")).toHaveLength(2);
    // The two still out in windows are no dots of the place, nor counted where it says how many.
    expect(d.dots()).toHaveLength(3);
    expect(d.place()?.querySelector(".ea-pos")?.textContent).toBe("3 / 3");
    expect(d.place()?.querySelector(".ea-pill-text")?.textContent).toContain("3");
    expect(d.place()?.querySelectorAll(".ea-pill-dot")).toHaveLength(3);
    d.off();
  });

  it("with its only answer out in a window, the place has nothing left and hides", async () => {
    const d = desk();
    await d.show(say("Alone."));
    d.place()
      ?.querySelector(".ea-grip")
      ?.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    expect(d.root.querySelectorAll(".ea-float")).toHaveLength(1);
    expect(d.place()?.hidden).toBe(true);
    // Back from its window, the place shows it again.
    d.root.querySelector<HTMLElement>(".ea-float-back")?.click();
    expect(d.place()?.hidden).toBe(false);
    expect(d.lead()).toBe("Alone.");
    d.off();
  });

  it("her task panel and a shared screen keep it out of the way", async () => {
    const attention = new Attention();
    const d = desk(attention);
    await d.show(say("Before."));
    d.ctx.store.set({ taskPanel: true });
    expect(d.place()?.hidden).toBe(true);
    d.ctx.store.set({ taskPanel: false });
    expect(d.place()?.dataset.state).toBe("folded");
    d.press(".ea-pill");
    attention.take({ ...OPEN, active: ["sharing"], hud: false });
    expect(d.place()?.hidden).toBe(true);
    const during = (await d.show(say("During."))) as { shown: boolean; why?: string };
    expect(during.shown).toBe(false);
    expect(during.why).toMatch(/shared/);
    expect(d.place()?.hidden).toBe(true);
    attention.take({ ...OPEN });
    expect(d.place()?.hidden).toBe(false);
    d.off();
  });

  it("a choice or a button sends her the next line as the person's own words", async () => {
    const d = desk();
    const lines: string[] = [];
    useLines(
      d.ctx.store,
      async () => {},
      async (text) => {
        lines.push(text);
      },
    );
    await d.show({
      blocks: [
        { type: "choices", items: ["12 months", "18 months"], say: "Make it {choice}" },
        {
          type: "actions",
          items: [{ title: "Add to calendar", say: "Add the plan to my calendar" }],
        },
      ],
    });
    const choices = '[data-part="choices"] .desk-chip';
    const chips = [...d.root.querySelectorAll<HTMLButtonElement>(choices)];
    chips[1]?.click();
    expect(chips.map((c) => c.getAttribute("aria-pressed"))).toEqual(["false", "true"]);
    d.press('[data-part="actions"] .desk-chip');
    expect(lines).toEqual(["Make it 18 months", "Add the plan to my calendar"]);
    d.off();
  });
});

describe("every answer is something to see", () => {
  it("her words become the turn's answer as they come; a card in the same turn takes its place", async () => {
    vi.useFakeTimers();
    const d = desk();
    const hub = answerHub(d.ctx);
    const turn = hub.turn("How do I share my screen?");
    turn.answer("Here is how.\n\n1. Open the call");
    vi.advanceTimersByTime(100);
    expect(d.lead()).toBe("Here is how.");
    expect(d.place()?.querySelector(".ea-title")?.textContent).toBe("How do I share my screen?");
    expect(d.place()?.hasAttribute("data-turn-shown")).toBe(true);
    turn.end({ text: "Here is how.\n\n1. Open the call\n2. Pick the window" });
    expect(d.place()?.querySelectorAll(".desk-step")).toHaveLength(2);
    const next = hub.turn("Compare the plans");
    next.answer("Let me lay them out.");
    vi.advanceTimersByTime(100);
    await d.show({
      title: "Plans",
      template: "compare",
      data: {
        items: [
          { title: "A", points: ["cheap"] },
          { title: "B", points: ["fast"], best: true },
        ],
      },
    });
    next.answer("Let me lay them out. B is faster.");
    next.end({ text: "Let me lay them out. B is faster." });
    vi.advanceTimersByTime(100);
    expect(hub.answers.list.map((a) => a.title)).toEqual(["How do I share my screen?", "Plans"]);
    expect(d.place()?.querySelector(".desk-options")).not.toBeNull();
    // A turn that failed leaves no answer of its own.
    const failed = hub.turn("Anything");
    failed.end({ text: "", reason: "failed" });
    expect(hub.answers.list).toHaveLength(2);
    d.off();
  });
});
