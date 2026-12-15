// @vitest-environment jsdom
// Where the thread to each of Eris's agents at work ends: its floating profile, its window, else beside her.
import { afterEach, describe, expect, it } from "vitest";
import type { SurfacePlacement } from "../modes/types";
import type { ShellCtx } from "../shell/context";
import { type DeskState, emptyState, Store } from "../shell/state";
import { offCanvas, toWindows } from "./moon-windows";
import type { MoonFace } from "./scene";
import type { PlacedThread } from "./threads";

afterEach(() => document.body.replaceChildren());

const win = (id: string) => ({ id, app: id, x: 0, y: 0, w: 1, h: 1 }) as SurfacePlacement;
const moon = (id: string, view: string): MoonFace => ({
  id,
  view,
  face: () => document.createElement("span"),
});

function shell() {
  const host = document.createElement("div");
  host.innerHTML = `<div class="agent-float" data-view="endue-agent:mina"><span class="agent-float-anchor"></span></div>`;
  document.body.append(host);
  host.getBoundingClientRect = () => new DOMRect(0, 0, 1600, 1000);
  const anchor = host.querySelector(".agent-float-anchor") as HTMLElement;
  const r = new DOMRect(100, 500, 40, 40);
  anchor.getBoundingClientRect = () => r;
  anchor.getClientRects = () => [r] as unknown as DOMRectList;
  const s = emptyState("en");
  const store = new Store({
    ...s,
    wm: {
      ...s.wm,
      windows: { "1": [win("local:claude")], "2": [win("local:codex")] },
      front: [{ id: "local:claude", z: 0, rect: { x: 1000, y: 0, w: 400, h: 300 } }],
    },
  } as unknown as DeskState);
  return { host, ctx: { store } as unknown as ShellCtx };
}

describe("the threads to Eris's agents", () => {
  it("go_to_the_agents_profile_or_window_on_screen_else_stay_beside_her", () => {
    const { host, ctx } = shell();
    // Her box at (600, 40): her centre is (664, 107).
    const [mina, claude, codex, ann] = toWindows(ctx, host, { x: 600, y: 40 }, [
      moon("a", "endue-agent:mina"),
      moon("b", "local:claude"),
      moon("c", "local:codex"),
      moon("d", "endue-agent:ann"),
    ]);
    // Mina floats: the thread ends on her ring, on the side that faces Eris.
    expect(mina?.window?.x).toBeGreaterThan(120 - 600);
    expect(mina?.window?.y).toBeLessThan(520 - 40);
    // Claude Code's screen is in front: the thread ends on its left border.
    expect(claude?.window?.x).toBeCloseTo(1000 - 600);
    // Codex's screen is on another desktop, and Ann is nowhere: their faces stay beside her.
    expect(codex?.window).toBeUndefined();
    expect(ann?.window).toBeUndefined();
  });
});

describe("an agent the thread canvas goes to (ADR 0766)", () => {
  it("has_no_moon_while_her_work_thread_reaches_it_on_the_desk", () => {
    const to = (view: string, more: Partial<PlacedThread>) =>
      ({ id: `1:handed:${view}`, view, windows: [], ...more }) as PlacedThread;
    const erisThreads = [
      to("local:claude", { on: "float" }),
      to("local:codex", { windows: ["local:codex"] }),
      to("endue-agent:mina", {}),
    ];
    const moons = [
      moon("a", "local:claude"),
      moon("b", "local:codex"),
      moon("c", "endue-agent:mina"),
      moon("d", "local:gemini"),
    ];
    // A profile or bar row counts only where it is on screen.
    const seen = (view: string) =>
      view === "local:claude" ? { id: view, box: { x: 0, y: 0, w: 44, h: 44 } } : undefined;
    expect(offCanvas({ erisThreads }, moons, seen).map((m) => m.id)).toEqual(["c", "d"]);
    expect(offCanvas({ erisThreads }, moons).map((m) => m.id)).toEqual(["a", "c", "d"]);
  });
});
