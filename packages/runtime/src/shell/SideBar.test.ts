// @vitest-environment jsdom
import type { A2ATask, LocalAgentRun } from "@endue-ai/bridge";
import { afterEach, describe, expect, it } from "vitest";
import { agentId, sampleDirectory } from "../bridge/directory";
import { localAgentsStub } from "../bridge/local-agents";
import { ManualClock } from "../clock";
import { testWindowManager } from "../wm/testing";
import { takeDesk } from "../wm/view";
import type { ShellCtx } from "./context";
import { t } from "./copy";
import { mountSideBar } from "./SideBar";
import { emptyState, Store } from "./state";
import { Ticker } from "./ticker";

/** The wall clock of these tests: a minute and five seconds into Codex's run. */
const NOW = Date.parse("2026-11-05T09:01:05Z");

const cleanups: (() => void)[] = [];
afterEach(() => {
  for (const off of cleanups.splice(0)) off();
  document.body.replaceChildren();
});

async function setup() {
  const store = new Store(emptyState("en"));
  const wm = testWindowManager();
  wm.connect((published) => takeDesk(store, published));
  const local = localAgentsStub({ epoch: 0, stepMs: 0 });
  store.set({ localAgents: await local.list() });
  const root = document.createElement("div");
  document.body.append(root);
  const ticker = new Ticker(new ManualClock());
  const ctx = {
    store,
    wm,
    ticker,
    bridge: { localAgents: local },
    runtime: {
      shortcuts: { focused: null },
      focusSurface: () => undefined,
      followSurface: () => undefined,
    },
    tr: (key: Parameters<typeof t>[1], vars?: Record<string, string | number>) =>
      t("en", key, vars),
    wall: () => NOW,
  } as unknown as ShellCtx;
  cleanups.push(mountSideBar(root, ctx), () => ticker.dispose());
  return { store, root };
}

/** The sample directory's Home space in the store: Mira works, Theo idles, Juno is inactive. */
function withDirectory(store: Store) {
  const directory = sampleDirectory(NOW);
  store.set({
    spaces: directory.spaces,
    spaceId: "sp_home",
    agents: directory.agents.map((a) => a.agent),
    spaceAgents: [agentId(1), agentId(2), agentId(3)],
    agentId: agentId(1),
    tasks: directory.tasks,
    directory: "ready",
  });
  return directory;
}

const running: LocalAgentRun = {
  runId: "run-1",
  agent: "codex",
  caller: "desk",
  prompt: "Rename the loader",
  cwd: "/Users/you/work/harbor",
  access: "read-only",
  state: "running",
  startedAt: "2026-11-05T09:00:00Z",
  text: "",
  tools: 0,
};

const one = (root: HTMLElement, selector: string) => {
  const el = root.querySelector<HTMLElement>(selector);
  if (!el) throw new Error(`no ${selector}`);
  return el;
};
const tooltip = (root: HTMLElement) => one(root, '[role="tooltip"]');
const lines = (root: HTMLElement) => [...tooltip(root).children].map((line) => line.textContent);
const over = (el: Element) => el.dispatchEvent(new Event("pointerover", { bubbles: true }));

describe("the agent bar's local agents", () => {
  it("registers every agent program the core found, above the directory's agents, each under its program's mark", async () => {
    const { root } = await setup();
    const group = root.querySelector("[data-local-agents]");
    expect(group?.getAttribute("aria-label")).toBe("Agents on this computer");
    const avatars = [...root.querySelectorAll<HTMLButtonElement>("[data-local-agent]")];
    expect(
      avatars.map((a) => [
        a.dataset.localAgent,
        a.querySelector("svg")?.getAttribute("data-mark"),
        a.getAttribute("aria-label"),
      ]),
    ).toEqual([
      ["claude", "claude", "Claude Code · on this computer"],
      ["codex", "codex", "Codex · on this computer"],
    ]);
    // A mark is a picture (ADR 0232): the name is the button's, and no letters stand in for it.
    for (const avatar of avatars) {
      expect(avatar.textContent).toBe("");
      expect(avatar.querySelector("svg")?.getAttribute("aria-hidden")).toBe("true");
    }
  });

  it("lights an agent while a run of it goes on", async () => {
    const { store, root } = await setup();
    store.set({ localRuns: [running] });
    const codex = root.querySelector<HTMLElement>('[data-local-agent="codex"]');
    expect(codex?.dataset.presence).toBe("working");
    expect(codex?.getAttribute("aria-label")).toBe("Codex · working");
    store.set({ localRuns: [{ ...running, state: "done" }] });
    expect(root.querySelector<HTMLElement>('[data-local-agent="codex"]')?.dataset.presence).toBe(
      "idle",
    );
  });

  it("floats the agent and sends the talk line to it on a click, opening no screen (ADR 0793)", async () => {
    const { store, root } = await setup();
    root.querySelector<HTMLButtonElement>('[data-local-agent="claude"]')?.click();
    expect(store.get().floats).toEqual([{ view: "local:claude" }]);
    expect(store.get().talkTo).toBe("local:claude");
    expect(store.get().composer.open).toBe(true);
    expect(store.get().focused).not.toBe("local:claude");
    expect(root.querySelector('[data-local-agent="claude"]')?.getAttribute("aria-pressed")).toBe(
      "false",
    );
  });

  it("shows no group on a desk that found none", async () => {
    const { store, root } = await setup();
    store.set({ localAgents: [] });
    expect(root.querySelector("[data-local-agents]")).toBeNull();
  });
});

describe("the agent bar at rest (#292)", () => {
  it("shows no caption, and rules divide the local programs, the agents and the spaces", async () => {
    const { store, root } = await setup();
    withDirectory(store);
    const bar = one(root, ".sidebar");
    expect(bar.querySelector(".rail-label")).toBeNull();
    const words = (bar.textContent ?? "").split(/[^A-Za-z]+/);
    for (const caption of ["Local", "This", "Agents", "Spaces"])
      expect(words).not.toContain(caption);
    expect(bar.querySelector(".bar-caption")).toBeNull();
    // The groups with a rule between them, and nothing before them (ADR 0555).
    expect(
      [...bar.children].map((part) =>
        part.getAttribute("role") === "group"
          ? part.getAttribute("aria-label")
          : (part.getAttribute("role") ?? part.getAttribute("data-key")),
      ),
    ).toEqual(["Agents on this computer", "separator", "Agents", "separator", "Spaces"]);
  });

  it("says an agent's state in `data-presence` and draws no dot", async () => {
    const { store, root } = await setup();
    withDirectory(store);
    store.set({ localRuns: [running] });
    const state = (selector: string) => {
      const avatar = one(root, selector);
      return [avatar.dataset.presence, avatar.getAttribute("aria-label")];
    };
    expect(state('[data-local-agent="codex"]')).toEqual(["working", "Codex · working"]);
    expect(state('[data-local-agent="claude"]')).toEqual([
      "idle",
      "Claude Code · on this computer",
    ]);
    expect(state(`[data-agent="${agentId(1)}"]`)).toEqual(["working", "Mira · working"]);
    expect(state(`[data-agent="${agentId(2)}"]`)).toEqual(["idle", "Theo"]);
    expect(state(`[data-agent="${agentId(3)}"]`)).toEqual(["waiting", "Juno · waiting"]);
    expect(root.querySelector(".avatar-dot")).toBeNull();
    expect(root.querySelector(".sidebar .dot")).toBeNull();
  });

  it("an agent a task waits on for an answer waits too, unless it works", async () => {
    const { store, root } = await setup();
    const directory = withDirectory(store);
    const asks = (target: number): A2ATask => ({
      ...(directory.tasks[0] as A2ATask),
      id: `a2a_asks_${target}`,
      targetAgentId: agentId(target),
      status: "input_required",
    });
    store.set({ tasks: [...directory.tasks, asks(1), asks(2)] });
    const theo = one(root, `[data-agent="${agentId(2)}"]`);
    expect(theo.dataset.presence).toBe("waiting");
    expect(theo.getAttribute("aria-label")).toBe("Theo · waiting");
    expect(one(root, `[data-agent="${agentId(1)}"]`).dataset.presence).toBe("working");
  });

  it("marks the selected agent and the selected space, and nothing else", async () => {
    const { store, root } = await setup();
    withDirectory(store);
    const marked = (selector: string) =>
      [...root.querySelectorAll<HTMLElement>(`.sidebar ${selector}`)].map(
        (el) => el.dataset.agent ?? el.dataset.space ?? el.dataset.localAgent,
      );
    expect(marked('[aria-pressed="true"]')).toEqual([agentId(1), "sp_home"]);
    expect(marked(".is-selected")).toEqual([agentId(1), "sp_home"]);
    store.set({ agentId: agentId(2) });
    expect(marked('[aria-pressed="true"]')).toEqual([agentId(2), "sp_home"]);
    expect(marked(".is-selected")).toEqual([agentId(2), "sp_home"]);
  });

  it("an agent called up on the desk is on: marked, its tooltip and description say so, until its profile is put away", async () => {
    const { store, root } = await setup();
    withDirectory(store);
    const on = () =>
      [...root.querySelectorAll<HTMLElement>(".sidebar .is-on-desk")].map(
        (el) => el.dataset.agent ?? el.dataset.space ?? el.dataset.localAgent,
      );
    expect(on()).toEqual([]);
    store.set({ floats: [{ view: `agent:${agentId(2)}` }, { view: "local:codex" }] });
    expect(on()).toEqual(["codex", agentId(2)]);
    const theo = one(root, `[data-agent="${agentId(2)}"]`);
    expect(theo.getAttribute("aria-label")).toBe("Theo");
    expect(theo.getAttribute("aria-description")).toBe("On the desk");
    over(theo);
    expect(lines(root)).toEqual(["Theo", "On the desk"]);
    over(one(root, `[data-agent="${agentId(1)}"]`));
    expect(lines(root)).toEqual(["Mira · working", "Sort the inbox · 4:12"]);
    expect(one(root, '[data-local-agent="claude"]').hasAttribute("aria-description")).toBe(false);
    // A press on the bar calls an agent up; its profile put away, the agent is off again.
    one(root, '[data-local-agent="claude"]').click();
    expect(on()).toEqual(["claude", "codex", agentId(2)]);
    store.set({ floats: [] });
    expect(on()).toEqual([]);
    expect(root.querySelector(".sidebar [aria-description]")).toBeNull();
  });

  it("dots an agent with an answer not seen yet, until the person sees it (ADR 0796)", async () => {
    const { store, root } = await setup();
    const dotted = () =>
      [...root.querySelectorAll<HTMLElement>(".sidebar .has-unread")].map(
        (el) => el.dataset.localAgent,
      );
    store.set({
      floats: [{ view: "local:codex" }],
      agentSends: [{ view: "local:codex", line: "hi", state: "done", at: 4, said: "Hello" }],
    });
    expect(dotted()).toEqual(["codex"]);
    const codex = one(root, '[data-local-agent="codex"]');
    expect(codex.getAttribute("aria-description")).toBe("New answer, On the desk");
    store.set({ agentSaidMarks: { "local:codex": { id: "send:4" } } });
    expect(dotted()).toEqual([]);
  });

  it("names an avatar in the bar's own tooltip on hover and on focus", async () => {
    const { store, root } = await setup();
    withDirectory(store);
    const claude = one(root, '[data-local-agent="claude"]');
    expect(tooltip(root).hidden).toBe(true);
    over(claude);
    expect(tooltip(root).hidden).toBe(false);
    expect(lines(root)).toEqual(["Claude Code · on this computer"]);
    one(root, ".sidebar").dispatchEvent(new Event("pointerleave"));
    expect(tooltip(root).hidden).toBe(true);
    claude.dispatchEvent(new Event("focusin", { bubbles: true }));
    expect(lines(root)).toEqual(["Claude Code · on this computer"]);
    expect(tooltip(root).hidden).toBe(false);
    claude.dispatchEvent(new Event("focusout", { bubbles: true }));
    expect(tooltip(root).hidden).toBe(true);
    // Labelled once (ADR 0193): the page's tooltip, and no `title` the compositor would draw too.
    // Seven avatars and spaces, then New agent and New space.
    expect(root.querySelectorAll(".sidebar button")).toHaveLength(9);
    expect(root.querySelector(".sidebar button[title]")).toBeNull();
  });

  it("a working agent's tooltip adds its goal and the time since it started", async () => {
    const { store, root } = await setup();
    withDirectory(store);
    store.set({ localRuns: [running] });
    over(one(root, '[data-local-agent="codex"]'));
    expect(lines(root)).toEqual(["Codex · working", "Rename the loader · 1:05"]);
    over(one(root, `[data-agent="${agentId(1)}"]`));
    expect(lines(root)).toEqual(["Mira · working", "Sort the inbox · 4:12"]);
    over(one(root, `[data-agent="${agentId(3)}"]`));
    expect(lines(root)).toEqual(["Juno · waiting"]);
    over(one(root, '[data-space="sp_home"]'));
    expect(lines(root)).toEqual(["Home"]);
    over(one(root, '[data-space="sp_studio"]'));
    expect(lines(root)).toEqual(["Studio", "Client work"]);
    // A run with nothing asked of it says the time alone; the bar's redraw keeps the tooltip.
    over(one(root, '[data-local-agent="codex"]'));
    store.set({ localRuns: [{ ...running, runId: "run-2", prompt: " " }] });
    expect(tooltip(root).hidden).toBe(false);
    expect(lines(root)).toEqual(["Codex · working", "1:05"]);
  });

  it("past six agents the last place opens the rest, named by the tooltip and no title", async () => {
    const { store, root } = await setup();
    const directory = withDirectory(store);
    const [first] = directory.agents;
    if (!first) throw new Error("no sample agent");
    // Cy, past the sixth place, has a colour of their own.
    const more = ["Ada", "Bo", "Cy", "Dee"].map((name, n) => ({
      ...first.agent,
      id: `ag_extra_${n}`,
      name,
      ...(name === "Cy" ? { personalColor: "#5FD0BE" } : {}),
    }));
    store.set({
      agents: [...store.get().agents, ...more],
      spaceAgents: [...store.get().spaceAgents, ...more.map((a) => a.id)],
    });
    expect(root.querySelectorAll(".sidebar [data-agent]")).toHaveLength(5);
    // A round avatar that shows how many (#1017).
    const rest = one(root, ".avatar-more");
    expect(rest.classList.contains("avatar")).toBe(true);
    expect(rest.textContent).toBe("+2");
    expect(rest.getAttribute("aria-label")).toBe("2 more agents");
    expect(rest.hasAttribute("title")).toBe(false);
    over(rest);
    expect(lines(root)).toEqual(["2 more agents"]);
    rest.click();
    expect(rest.isConnected).toBe(false);
    expect(one(root, ".avatar-more").getAttribute("aria-expanded")).toBe("true");
    const list = one(root, ".agents-popover");
    expect([...list.querySelectorAll("[data-agent]")].map((a) => a.textContent)).toEqual([
      "CCy",
      "DDee",
    ]);
    // Open, the list says what the tooltip would.
    expect(tooltip(root).hidden).toBe(true);
  });

  it("the folded bar has no captions, and rules part only groups with members", async () => {
    const { store, root } = await setup();
    const directory = withDirectory(store);
    const [first] = directory.agents;
    if (!first) throw new Error("no sample agent");
    const more = ["Ada", "Bo", "Cy", "Dee"].map((name, n) => ({
      ...first.agent,
      id: `ag_x_${n}`,
      name,
    }));
    store.set({
      agents: [...store.get().agents, ...more],
      spaceAgents: [...store.get().spaceAgents, ...more.map((a) => a.id)],
    });
    const buttons = [...root.querySelectorAll<HTMLElement>(".sidebar button")];
    const keys = buttons.map((b) => b.dataset.key);
    expect(keys.slice(keys.indexOf("agents-more"))).toEqual([
      "agents-more",
      "agents-new",
      ...directory.spaces.map((sp) => `space-${sp.id}`),
      "spaces-new",
    ]);
    for (const button of buttons) {
      // An avatar's letter, the count of the rest, or a mark or an icon with no text at all.
      expect(button.textContent, button.dataset.key).toMatch(/^(\S|\+\d+)?$/u);
      // Each is named once, and its tooltip says that name (its first line; a working agent's
      // second says what it does).
      button.dispatchEvent(new Event("focusin", { bubbles: true }));
      expect(lines(root)[0], button.dataset.key).toBe(button.getAttribute("aria-label"));
    }
    const parts = () =>
      [...one(root, ".sidebar").children].map(
        (part) => part.getAttribute("aria-label") ?? part.getAttribute("role"),
      );
    expect(parts()).toEqual([
      "Agents on this computer",
      "separator",
      "Agents",
      "separator",
      "Spaces",
    ]);
    // With no program on this computer, its group and its rule go: one rule is left.
    store.set({ localAgents: [] });
    expect(parts()).toEqual(["Agents", "separator", "Spaces"]);
  });

  it("the agent bar has no Show names and no Keep open: its first control is its first avatar", async () => {
    const { store, root } = await setup();
    withDirectory(store);
    const bar = one(root, ".sidebar");
    expect(bar.querySelector('[data-key="agents-unfold"]')).toBeNull();
    expect(bar.querySelector('[data-key="agents-pin"]')).toBeNull();
    for (const name of ["Show names", "Hide names", "Keep open"])
      expect(bar.querySelector(`[aria-label="${name}"]`), name).toBeNull();
    const first = bar.querySelector<HTMLElement>("button");
    expect(first?.dataset.key).toBe("local-claude");
    // Pointer and keyboard in it, it stays the folded bar.
    bar.dispatchEvent(new Event("pointerenter"));
    first?.focus();
    expect(bar.classList.contains("is-unfolded")).toBe(false);
    expect(bar.querySelector(".bar-row, .bar-caption")).toBeNull();
  });
});
