// @vitest-environment jsdom
// Hovering Eris while sub-agents work shows who each one is and what it is doing (fleet-card.ts).
import type { LocalAgentRun } from "@endue-ai/bridge";
import { afterEach, describe, expect, it } from "vitest";
import { ManualClock } from "../clock";
import type { ShellCtx } from "../shell/context";
import type { Lang } from "../shell/copy";
import { emptyState, Store } from "../shell/state";
import { Ticker } from "../shell/ticker";
import type { Helper } from "./delegation";
import { FLEET_CARD, mountFleetCard, placeFleet } from "./fleet-card";

const WALL = Date.parse("2026-12-09T10:03:00.000Z");
const PNG = "data:image/png;base64,iVBORw0KGgo=";
const MINUTE = 60_000;

const run = (runId: string, patch: Partial<LocalAgentRun> = {}): LocalAgentRun => ({
  runId,
  agent: "claude",
  caller: "agent:eris",
  prompt: "Read the release notes and list what changed",
  cwd: "/work",
  access: "read-only",
  state: "running",
  startedAt: "2026-12-09T10:00:00.000Z",
  text: "",
  tools: 0,
  ...patch,
});
const helper = (id: string, patch: Partial<Helper> = {}): Helper => ({
  id,
  batch: "batch-1",
  source: "endue",
  agent: "ag_mina",
  task: "Summarize\n  today's agenda",
  name: "Mina",
  state: "running",
  text: "",
  ...patch,
});

const offs: (() => void)[] = [];
afterEach(() => {
  for (const off of offs.splice(0)) off();
  document.body.replaceChildren();
});

function mount(lang: Lang = "en") {
  const clock = new ManualClock();
  const ticker = new Ticker(clock);
  const ctx = {
    store: new Store(emptyState(lang)),
    ticker,
    wall: () => WALL + clock.now(),
  } as unknown as ShellCtx;
  const root = document.createElement("div");
  const eris = document.createElement("div");
  eris.className = "eris";
  eris.tabIndex = 0;
  root.append(eris);
  document.body.append(root);
  const off = mountFleetCard(root, ctx, eris, () => ({
    at: { x: 100, y: 200 },
    size: { width: 1200, height: 800 },
  }));
  offs.push(off, () => ticker.dispose());
  const card = () => root.querySelector<HTMLElement>(`#${FLEET_CARD}`);
  const shown = () => card()?.hidden === false;
  const text = (selector: string) =>
    [...root.querySelectorAll(selector)].map((node) => node.textContent);
  const fire = (type: string) => eris.dispatchEvent(new Event(type));
  const work = (patch: { localRuns?: LocalAgentRun[]; helpers?: Helper[] }) =>
    ctx.store.set((s) => ({ ...patch, endue: { ...s.endue, pictures: { ag_mina: PNG } } }));
  return { ctx, clock, eris, card, shown, text, fire, work };
}

describe("the card of who works with Eris", () => {
  it("shows on hover with a row per sub-agent, follows the work and goes with the last of it", () => {
    const m = mount();
    m.work({
      localRuns: [run("r1")],
      helpers: [
        helper("batch-1-1"),
        helper("batch-1-2", { agent: "ag_jun", name: "Jun", state: "queued" }),
      ],
    });
    expect(m.shown()).toBe(false);
    m.fire("pointerenter");
    expect(m.shown()).toBe(true);
    const card = m.card();
    expect(card?.classList.contains("popover")).toBe(true);
    expect(card?.getAttribute("role")).toBe("tooltip");
    expect(m.eris.getAttribute("aria-describedby")).toBe(FLEET_CARD);
    expect(m.text(".eris-fleet-title")).toEqual(["Working with 3 agents"]);
    expect(m.text(".eris-fleet-name")).toEqual(["Claude Code", "Mina", "Jun"]);
    expect(m.text(".eris-fleet-task")).toEqual([
      "Read the release notes and list what changed",
      "Summarize today's agenda",
      "Summarize today's agenda",
    ]);
    expect(m.text(".eris-fleet-time")).toEqual(["3 minutes", "Just started", "Queued"]);
    // Each row's face: the program's mark, the agent's picture, its initial.
    const faces = card?.querySelectorAll<HTMLElement>(".eris-fleet-row .eris-face") ?? [];
    expect([...faces].map((face) => face.dataset.face)).toEqual(["claude", "picture", "initial"]);
    expect(faces[0]?.querySelector('svg[data-mark="claude"]')).not.toBeNull();
    expect(faces[1]?.querySelector("img")?.getAttribute("src")).toBe(PNG);
    expect(faces[2]?.textContent).toBe("J");
    // Beside her, inside the desk.
    expect([card?.style.left, card?.style.width, card?.dataset.side]).toEqual([
      "236px",
      "288px",
      "right",
    ]);

    // The times turn over with the minutes, and new work joins while it shows.
    m.clock.advance(MINUTE);
    expect(m.text(".eris-fleet-time")).toEqual(["4 minutes", "1 minute", "Queued"]);
    m.work({ localRuns: [run("r1"), run("r2", { agent: "codex", prompt: "Review" })] });
    expect(m.text(".eris-fleet-name")).toEqual(["Claude Code", "Codex", "Mina", "Jun"]);
    expect(m.text(".eris-fleet-title")).toEqual(["Working with 4 agents"]);

    m.work({
      localRuns: [run("r1", { state: "done" }), run("r2", { state: "done" })],
      helpers: [helper("batch-1-1", { state: "done" }), helper("batch-1-2", { state: "failed" })],
    });
    expect(m.shown()).toBe(false);
    expect(m.eris.hasAttribute("aria-describedby")).toBe(false);
  });

  it("shows nothing while no one works with her, and steps aside on leave, press and Escape", () => {
    const m = mount();
    m.fire("pointerenter");
    expect(m.shown()).toBe(false);
    m.work({ helpers: [helper("batch-1-1")] });
    expect(m.shown()).toBe(true);
    m.fire("pointerleave");
    expect(m.shown()).toBe(false);
    m.fire("pointerenter");
    m.fire("pointerdown");
    expect(m.shown()).toBe(false);
    m.fire("pointerenter");
    m.eris.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    expect(m.shown()).toBe(false);
  });

  it("shows on keyboard focus without taking it, and hides on blur", () => {
    const m = mount();
    m.work({ helpers: [helper("batch-1-1")] });
    // A click's focus is not shown, and neither is the card.
    m.eris.focus();
    expect(m.shown()).toBe(false);
    m.eris.blur();
    // A key moved the focus here: the browser shows it (jsdom does not tell `:focus-visible`).
    Object.defineProperty(m.eris, "matches", { value: (s: string) => s === ":focus-visible" });
    m.eris.focus();
    expect(m.shown()).toBe(true);
    expect(document.activeElement).toBe(m.eris);
    expect(m.card()?.querySelector("[tabindex], button, a")).toBeNull();
    m.eris.blur();
    expect(m.shown()).toBe(false);
  });

  it("speaks the desk's language", () => {
    const m = mount("ko");
    m.work({ localRuns: [run("r1")], helpers: [helper("batch-1-1")] });
    m.fire("pointerenter");
    expect(m.text(".eris-fleet-title")).toEqual(["에이전트 2명과 일하는 중"]);
    expect(m.text(".eris-fleet-time")).toEqual(["3분째", "방금 시작"]);
  });

  it("keeps to six rows, those at work first, and says how many more there are", () => {
    const m = mount();
    const queued = helper("batch-1-0", { name: "Waiting", state: "queued" });
    const busy = Array.from({ length: 7 }, (_, i) =>
      helper(`batch-1-${i + 1}`, { name: `A${i + 1}` }),
    );
    m.work({ helpers: [queued, ...busy] });
    m.fire("pointerenter");
    expect(m.text(".eris-fleet-title")).toEqual(["Working with 8 agents"]);
    expect(m.text(".eris-fleet-name")).toEqual(["A1", "A2", "A3", "A4", "A5", "A6"]);
    expect(m.text(".eris-fleet-more")).toEqual(["And 2 more"]);
  });
});

describe("where the card goes", () => {
  const desk = { width: 1200, height: 800 };
  it("right of her, level with her orb", () => {
    expect(placeFleet({ x: 100, y: 200 }, desk, 120)).toEqual({
      left: 236,
      top: 207,
      width: 288,
      side: "right",
    });
  });
  it("left of her near the right edge, and always inside the desk", () => {
    expect(placeFleet({ x: 1060, y: 200 }, desk, 120)).toMatchObject({ left: 764, side: "left" });
    expect(placeFleet({ x: 1060, y: 700 }, desk, 200)).toMatchObject({ top: 592 });
    const narrow = placeFleet({ x: 86, y: 0 }, { width: 300, height: 800 }, 120);
    expect(narrow).toMatchObject({ left: 8, top: 8, width: 284 });
  });
});
