// @vitest-environment jsdom
// The agents' floating profiles (ADR 0460): called up on the bar, chosen by a press, opened, put away.
import type { LocalAgent, LocalAgentRun } from "@endue-ai/bridge";
import { afterEach, describe, expect, it } from "vitest";
import { ManualClock } from "../clock";
import { testWindowManager } from "../wm/testing";
import { takeDesk } from "../wm/view";
import { callAgent, FLOAT, inside, mountAgentFloats, putAway, spotOf } from "./agent-floats";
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
  const ticker = new Ticker(new ManualClock());
  const ctx = {
    store,
    wm,
    ticker,
    reduced: () => true,
    tr: (key: Parameters<typeof t>[1], vars?: Record<string, string>) => t("en", key, vars),
    runtime: { shortcuts: { focused: null }, focusSurface: () => {}, followSurface: () => {} },
    bridge: { agents: { card: async () => ({}) } },
  } as unknown as ShellCtx;
  cleanups.push(mountAgentFloats(shell, ctx), () => ticker.dispose());
  const float = (view: string) =>
    shell.querySelector<HTMLElement>(`.agent-float[data-view="${CSS.escape(view)}"]`);
  return { shell, store, ctx, input, float };
}

const windows = (store: Store) =>
  Object.values(store.get().wm.windows)
    .flat()
    .map((w) => w.id);

describe("an agent's floating profile", () => {
  it("a_bar_press_floats_the_agent_once_chooses_it_and_opens_its_window", async () => {
    const { store, ctx, float } = setup();
    callAgent(ctx, "local:claude", { open: true });
    callAgent(ctx, "local:claude", { open: true });
    expect(store.get().floats).toEqual([{ view: "local:claude" }]);
    expect(store.get().talkTo).toBe("local:claude");
    await settle(() => windows(store).includes("local:claude"));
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
