// @vitest-environment jsdom
// The agents' floating profiles (ADR 0460): called up on the bar with no window (ADR 0793), chosen
// by a press, opened, put away.
import type { LocalAgent, LocalAgentRun } from "@endue-ai/bridge";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ManualClock } from "../clock";
import type { Helper } from "../eris/delegation";
import { SETTLE_MS } from "../sweep/group";
import { heldWindows } from "../wm/host";
import { testWindowManager } from "../wm/testing";
import { takeDesk } from "../wm/view";
import {
  callAgent,
  FLOAT,
  inside,
  mountAgentFloats,
  pressAgent,
  putAway,
  spotOf,
} from "./agent-floats";
import type { ShellCtx } from "./context";
import { t } from "./copy";
import { emptyState, Store } from "./state";
import { Ticker } from "./ticker";

const cleanups: (() => void)[] = [];
afterEach(() => {
  for (const off of cleanups.splice(0)) off();
  document.body.replaceChildren();
});

const claude = { id: "claude", name: "Claude Code" } as LocalAgent;
const codex = { id: "codex", name: "Codex" } as LocalAgent;

function setup() {
  const shell = document.createElement("div");
  shell.className = "shell";
  const input = document.createElement("input");
  input.id = "composer-input";
  shell.append(input);
  document.body.append(shell);
  const store = new Store({
    ...emptyState("en"),
    localAgents: [claude, codex],
    agents: [{ id: "mira", name: "Mira", slug: "mira", status: "active" } as never],
  });
  const wm = testWindowManager();
  wm.connect((published) => takeDesk(store, published));
  const grab = vi.spyOn(wm, "grab");
  const ticker = new Ticker(new ManualClock());
  const ctx = {
    store,
    wm,
    held: heldWindows(),
    ticker,
    reduced: () => true,
    tr: (key: Parameters<typeof t>[1], vars?: Record<string, string>) => t("en", key, vars),
    runtime: { shortcuts: { focused: null }, focusSurface: () => {}, followSurface: () => {} },
    bridge: { agents: { card: async () => ({}) } },
  } as unknown as ShellCtx;
  cleanups.push(mountAgentFloats(shell, ctx), () => ticker.dispose());
  const float = (view: string) =>
    shell.querySelector<HTMLElement>(`.agent-float[data-view="${CSS.escape(view)}"]`);
  return { shell, store, ctx, input, float, grab };
}

const windows = (store: Store) =>
  Object.values(store.get().wm.windows)
    .flat()
    .map((w) => w.id);

describe("an agent's floating profile", () => {
  it("a_bar_press_floats_the_agent_once_chooses_it_and_opens_the_line_not_its_window", async () => {
    // As the person asked on the Mac (12-17): its window comes up from its answer, not the bar.
    const { store, ctx, float, input } = setup();
    pressAgent(ctx, "local:claude");
    pressAgent(ctx, "local:claude");
    expect(store.get().floats).toEqual([{ view: "local:claude" }]);
    expect(store.get().talkTo).toBe("local:claude");
    expect(store.get().composer.open).toBe(true);
    expect(document.activeElement).toBe(input);
    await new Promise((r) => setTimeout(r, 50));
    expect(windows(store)).not.toContain("local:claude");
    const el = float("local:claude");
    expect(el).not.toBeNull();
    expect(el?.dataset.chosen).toBe("");
    expect(el?.querySelector(".agent-float-name")?.textContent).toBe("Claude Code");
    // The program's mark is its face.
    expect(el?.querySelector(".agent-float-face svg")).not.toBeNull();
    expect(el?.querySelector(".agent-float-face")?.getAttribute("aria-label")).toBe(
      "Talk to Claude Code · Idle",
    );
  });

  it("a_bar_press_on_an_agent_the_line_cannot_take_opens_its_window", async () => {
    const { store, ctx } = setup();
    pressAgent(ctx, "agent:mira");
    expect(store.get().floats).toEqual([{ view: "agent:mira" }]);
    await settle(() => windows(store).includes("agent:mira"));
  });

  it("a_press_on_a_profile_sends_the_line_there_with_the_caret_in_it", () => {
    const { store, ctx, float, input } = setup();
    callAgent(ctx, "local:claude");
    callAgent(ctx, "agent:mira");
    expect(store.get().talkTo).toBe("agent:mira");
    expect(float("local:claude")?.hasAttribute("data-chosen")).toBe(false);
    float("local:claude")?.querySelector<HTMLButtonElement>(".agent-float-face")?.click();
    expect(store.get().talkTo).toBe("local:claude");
    expect(store.get().composer.open).toBe(true);
    expect(document.activeElement).toBe(input);
    expect(
      float("local:claude")?.querySelector(".agent-float-face")?.getAttribute("aria-pressed"),
    ).toBe("true");
  });

  it("a_press_on_an_agent_that_cannot_take_a_line_opens_its_window_and_chooses_nothing", async () => {
    const { store, ctx, float } = setup();
    callAgent(ctx, "agent:mira");
    const mira = float("agent:mira");
    const face = mira?.querySelector<HTMLButtonElement>(".agent-float-face");
    // The line cannot go to an agent of the directory (ADR 0729): its profile is never the chosen
    // one, and says what a press does.
    expect(mira?.hasAttribute("data-chosen")).toBe(false);
    expect(face?.hasAttribute("aria-pressed")).toBe(false);
    expect(face?.getAttribute("aria-label")).toBe(`${t("en", "floatOpen", { x: "Mira" })} · Idle`);
    face?.click();
    await settle(() => windows(store).includes("agent:mira"));
    expect(store.get().composer.open).toBe(false);
  });

  it("its_open_button_opens_the_window_and_its_close_puts_it_away", async () => {
    const { store, ctx, float } = setup();
    callAgent(ctx, "local:codex");
    expect(windows(store)).not.toContain("local:codex");
    float("local:codex")?.querySelector<HTMLButtonElement>(".agent-float-open")?.click();
    await settle(() => windows(store).includes("local:codex"));
    float("local:codex")?.querySelector<HTMLButtonElement>(".agent-float-close")?.click();
    expect(store.get().floats).toEqual([]);
    expect(store.get().talkTo).toBeNull();
    expect(float("local:codex")).toBeNull();
  });

  it("putting_away_another_profile_keeps_the_choice", () => {
    const { store, ctx } = setup();
    callAgent(ctx, "local:codex");
    callAgent(ctx, "local:claude");
    putAway(ctx, "local:codex");
    expect(store.get().talkTo).toBe("local:claude");
    expect(store.get().floats).toEqual([{ view: "local:claude" }]);
  });

  it("an_agent_at_work_says_so_and_one_no_longer_listed_is_not_drawn", () => {
    const { store, ctx, float } = setup();
    callAgent(ctx, "local:claude");
    store.set({
      localRuns: [{ runId: "r1", agent: "claude", state: "running" } as LocalAgentRun],
    });
    expect(float("local:claude")?.dataset.presence).toBe("working");
    expect(
      float("local:claude")?.querySelector(".agent-float-face")?.getAttribute("aria-label"),
    ).toBe("Talk to Claude Code · Working");
    store.set({ localAgents: [codex] });
    expect(float("local:claude")).toBeNull();
  });
});

describe("profiles picked on the desk (ADR 0565)", () => {
  const at = (el: HTMLElement | null) => ({
    x: Number.parseFloat(el?.style.left ?? ""),
    y: Number.parseFloat(el?.style.top ?? ""),
  });
  const pointer = (type: string, x: number, y: number) =>
    new PointerEvent(type, {
      bubbles: true,
      cancelable: true,
      pointerId: 1,
      isPrimary: true,
      button: 0,
      clientX: x,
      clientY: y,
    });
  /** Press `el` at (100, 100) and drag it by `dx`, `dy`. */
  const drag = (el: HTMLElement, dx: number, dy: number) => {
    el.dispatchEvent(pointer("pointerdown", 100, 100));
    window.dispatchEvent(pointer("pointermove", 100 + dx / 2, 100 + dy / 2));
    window.dispatchEvent(pointer("pointermove", 100 + dx, 100 + dy));
    window.dispatchEvent(pointer("pointerup", 100 + dx, 100 + dy));
  };
  function picked() {
    const t = setup();
    t.shell.getBoundingClientRect = () =>
      ({ left: 0, top: 0, width: 1200, height: 800, right: 1200, bottom: 800 }) as DOMRect;
    HTMLElement.prototype.setPointerCapture = () => undefined;
    HTMLElement.prototype.releasePointerCapture = () => undefined;
    callAgent(t.ctx, "local:claude");
    callAgent(t.ctx, "local:codex");
    t.store.set((s) => ({
      floats: [
        { view: "local:claude", at: { x: 200, y: 200 } },
        { view: "local:codex", at: { x: 400, y: 300 } },
      ],
      sweep: { ...s.sweep, floats: ["local:claude", "local:codex"] },
    }));
    return t;
  }
  const placedAt = (store: Store) =>
    Object.fromEntries(store.get().floats.map((f) => [f.view, f.at]));
  const notes = { id: "notes", app: "endue.notes", x: 300, y: 120, w: 400, h: 300, pinned: false };

  it("a_drag_on_a_picked_profile_moves_every_picked_one", () => {
    const { store, float, grab } = picked();
    expect(float("local:claude")?.hasAttribute("data-picked")).toBe(true);
    drag(float("local:claude") as HTMLElement, 60, 40);
    expect(grab).not.toHaveBeenCalled();
    expect(placedAt(store)).toEqual({
      "local:claude": { x: 260, y: 240 },
      "local:codex": { x: 460, y: 340 },
    });
    // One not picked moves alone.
    store.set((s) => ({ sweep: { ...s.sweep, floats: ["local:codex"] } }));
    expect(float("local:claude")?.hasAttribute("data-picked")).toBe(false);
    drag(float("local:claude") as HTMLElement, -60, 0);
    expect(placedAt(store)["local:claude"]).toEqual({ x: 200, y: 240 });
    expect(placedAt(store)["local:codex"]).toEqual({ x: 460, y: 340 });
  });

  it("with_a_window_picked_too_it_grabs_the_group_and_the_profiles_follow_its_held_window", async () => {
    const { store, ctx, float, grab } = picked();
    await ctx.wm.edit([{ op: "place", placement: notes }]);
    store.set((s) => ({ sweep: { ...s.sweep, selected: ["notes"] } }));
    const claude = float("local:claude") as HTMLElement;
    drag(claude, 80, 20);
    expect(grab).toHaveBeenCalledWith(
      { kind: "group", window: "notes", with: [] },
      { x: 100, y: 100 },
    );
    // The window manager moves them: the page's own drag left them where they were.
    expect(placedAt(store)["local:claude"]).toEqual({ x: 200, y: 200 });
    ctx.held.hold("notes", { x: 380, y: 140, w: 400, h: 300 });
    expect(at(claude)).toEqual({ x: 280, y: 220 });
    expect(at(float("local:codex"))).toEqual({ x: 480, y: 320 });
    // Let go: the desk the drop publishes says where the window landed, and they stay there.
    ctx.held.hold(null);
    await ctx.wm.edit([{ op: "place", placement: { ...notes, x: 380, y: 140 } }]);
    expect(placedAt(store)).toEqual({
      "local:claude": { x: 280, y: 220 },
      "local:codex": { x: 480, y: 320 },
    });
    expect(at(claude)).toEqual({ x: 280, y: 220 });
  });

  it("a_group_the_window_manager_puts_back_takes_the_profiles_back", async () => {
    const { store, ctx, float } = picked();
    await ctx.wm.edit([{ op: "place", placement: notes }]);
    store.set((s) => ({ sweep: { ...s.sweep, selected: ["notes"] } }));
    ctx.held.hold("notes", { x: 500, y: 120, w: 400, h: 300 });
    expect(at(float("local:claude"))).toEqual({ x: 400, y: 200 });
    // Escape: no desk follows.
    ctx.held.hold(null);
    await new Promise((r) => setTimeout(r, SETTLE_MS + 20));
    expect(at(float("local:claude"))).toEqual({ x: 200, y: 200 });
    expect(placedAt(store)["local:claude"]).toEqual({ x: 200, y: 200 });
  });
});

describe("a profile raised for work Eris handed (JN-01)", () => {
  const row = (agent: string, state: Helper["state"]) =>
    ({ id: `b1-${agent}`, batch: "b1", source: "local", agent, task: "Go", state }) as Helper;

  it("floats_while_its_handed_work_runs_or_waits_and_goes_when_it_ends", () => {
    const { store, ctx, float } = setup();
    store.set({ helpers: [row("codex", "queued"), row("claude", "running")] });
    expect(store.get().floats).toEqual([
      { view: "local:codex", raised: true },
      { view: "local:claude", raised: true },
    ]);
    expect(float("local:codex")).not.toBeNull();
    // Called up while it works, it is the person's: it stays.
    callAgent(ctx, "local:claude");
    store.set({ helpers: [row("codex", "done"), row("claude", "done")] });
    expect(store.get().floats).toEqual([{ view: "local:claude" }]);
    expect(float("local:codex")).toBeNull();
  });

  it("says_under_its_name_what_its_handed_work_does_now", () => {
    const { store, float } = setup();
    const busy = { ...row("claude", "running"), runId: "run-1" };
    store.set({
      helpers: [busy],
      localSteps: { "run-1": { tool: "Bash", detail: "pnpm test" } },
    });
    const gist = float("local:claude")?.querySelector<HTMLElement>(".agent-float-gist");
    expect(gist?.hidden).toBe(false);
    expect(gist?.textContent).toBe("Running pnpm test");
    store.set({ localSteps: {} });
    expect(gist?.hidden).toBe(true);
  });

  it("a_profile_the_person_floated_stays_after_the_work", () => {
    const { store, ctx } = setup();
    callAgent(ctx, "local:codex");
    store.set({ helpers: [row("codex", "needs_input")] });
    expect(store.get().floats).toEqual([{ view: "local:codex" }]);
    store.set({ helpers: [row("codex", "stopped")] });
    expect(store.get().floats).toEqual([{ view: "local:codex" }]);
  });
});

describe("where a profile floats", () => {
  const host = { left: 0, top: 0, width: 1200, height: 800 } as DOMRect;
  it("first_beside_its_row_on_the_bar_below_any_it_would_hide", () => {
    const row = { left: 8, top: 100, right: 48, height: 40 } as DOMRect;
    const first = spotOf(row, host, []);
    expect(first).toEqual({ x: 48 + 24, y: 100 + 20 - FLOAT.face / 2 });
    expect(spotOf(row, host, [first])).toEqual({ x: first.x, y: first.y + 64 });
  });

  it("always_inside_the_shell", () => {
    expect(inside({ x: -40, y: 900 }, 1200, 800)).toEqual({ x: 8, y: 800 - FLOAT.h - 8 });
  });
});

/** Wait for what the window manager publishes. */
async function settle(done: () => boolean) {
  for (let i = 0; i < 50 && !done(); i++) await new Promise((r) => setTimeout(r, 0));
  expect(done()).toBe(true);
}
