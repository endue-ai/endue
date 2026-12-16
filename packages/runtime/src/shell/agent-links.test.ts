// @vitest-environment jsdom
// The links from an agent at work to the windows it looks at (ADR 0460).

import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { LocalAgent, LocalAgentRun } from "@endue-ai/bridge";
import { afterEach, describe, expect, it } from "vitest";
import { ManualClock } from "../clock";
import { THREADS_INTENSITY } from "../eris/threads-settings";
import type { SurfacePlacement } from "../modes/types";
import { Settings } from "../settings";
import {
  erisLooksAt,
  LINK,
  linkEnds,
  linkMode,
  linkOf,
  mountAgentLinks,
  roundPoint,
  shapeLink,
} from "./agent-links";
import type { ShellCtx } from "./context";
import { type DeskState, emptyState, Store } from "./state";
import { Ticker } from "./ticker";

const cleanups: (() => void)[] = [];
afterEach(() => {
  for (const off of cleanups.splice(0)) off();
  document.body.replaceChildren();
});

const win = (id: string) => ({ id, app: id, x: 0, y: 0, w: 1, h: 1 }) as SurfacePlacement;
const running = { runId: "r1", agent: "claude", state: "running" } as LocalAgentRun;

/** A shell with Eris out, Claude Code's profile, its screen and Notes in front, Files elsewhere. */
function mounted(native: boolean) {
  if (native) {
    document.documentElement.classList.add("desk-compositor");
    cleanups.push(() => document.documentElement.classList.remove("desk-compositor"));
  }
  const host = document.createElement("div");
  host.className = "shell";
  host.innerHTML = `
    <div class="eris"><span class="eris-anchor"></span></div>
    <div class="agent-float" data-view="local:claude"><span class="agent-float-anchor"></span></div>`;
  document.body.append(host);
  const box = (el: Element | null, r: DOMRect) => {
    if (!el) return;
    el.getBoundingClientRect = () => r;
    el.getClientRects = () => [r] as unknown as DOMRectList;
  };
  box(host.querySelector(".eris-anchor"), new DOMRect(600, 40, 104, 104));
  box(host.querySelector(".agent-float-anchor"), new DOMRect(60, 200, 44, 44));
  const s = emptyState("en");
  const store = new Store({
    ...s,
    localAgents: [{ id: "claude", name: "Claude Code" } as LocalAgent],
    floats: [{ view: "local:claude" }],
    wm: {
      ...s.wm,
      windows: { "1": [win("notes"), win("local:claude")], "2": [win("files")] },
      front: [
        { id: "notes", z: 0, rect: { x: 300, y: 300, w: 400, h: 300 } },
        { id: "local:claude", z: 1, rect: { x: 800, y: 300, w: 400, h: 300 } },
      ],
    },
  } as unknown as DeskState);
  const ticker = new Ticker(new ManualClock());
  const settings = new Settings();
  const ctx = { store, ticker, reduced: () => true, runtime: { settings } } as unknown as ShellCtx;
  cleanups.push(mountAgentLinks(host, ctx), () => ticker.dispose());
  const eris = host.querySelector<HTMLElement>(".eris-anchor") as HTMLElement;
  const claude = host.querySelector<HTMLElement>(".agent-float-anchor") as HTMLElement;
  const links = () => [...host.querySelectorAll(".talk-link")];
  return { host, store, settings, eris, claude, links };
}

const settle = () => new Promise((r) => setTimeout(r, 0));

describe("an agent's links", () => {
  it("a_link_starts_on_the_faces_circle_and_ends_on_the_windows_border", () => {
    const face = { x: 0, y: 0, w: 40, h: 40 };
    const window = { x: 200, y: 0, w: 100, h: 40 };
    const { from, to } = linkEnds(face, window);
    expect(Math.hypot(from.x - 20, from.y - 20)).toBeCloseTo(20);
    expect(from).toEqual({ x: 40, y: 20 });
    expect(to).toEqual({ x: 200, y: 20 });
    expect(roundPoint({ x: 0, y: 0, w: 40, h: 40 }, { x: 20, y: 20 })).toEqual({ x: 20, y: 0 });
  });

  it("it_is_laid_again_only_when_an_end_moved", () => {
    const svg = linkOf(document);
    expect(shapeLink(svg, { x: 0, y: 0 }, { x: 100, y: 50 })).toBe(true);
    expect(shapeLink(svg, { x: 0, y: 0 }, { x: 100, y: 50 })).toBe(false);
    expect(shapeLink(svg, { x: 0, y: 0 }, { x: 120, y: 50 })).toBe(true);
  });

  it("eris_looks_at_the_windows_she_uses_in_front", () => {
    const s = emptyState("en");
    const state = {
      ...s,
      erisWindows: [
        { id: "notes", glow: 1 },
        { id: "files", glow: 1 },
        { id: "mail", glow: 0 },
      ],
      wm: { ...s.wm, windows: { "1": [win("notes"), win("mail")], "2": [win("files")] } },
    } as unknown as DeskState;
    expect(erisLooksAt(state)).toEqual(["notes"]);
  });

  it.each([false, true])("show only while their agent works (compositor %s)", async (native) => {
    const m = mounted(native);
    await settle();
    // Nobody at work: no link.
    expect(m.links()).toHaveLength(0);
    expect(m.eris.hasAttribute("data-link-windows")).toBe(false);
    // Eris uses Notes; Claude Code runs in its screen. Her light threads show: they are her one
    // line to Notes, so she has no link of her own (ADR 0770).
    m.store.set({ erisWindows: [{ id: "notes", glow: 1 }], localRuns: [running] });
    await settle();
    if (native) expect(m.eris.hasAttribute("data-link-windows")).toBe(false);
    else expect(m.links()).toHaveLength(1);
    // With her threads off, her link shows again.
    m.settings.set(THREADS_INTENSITY, "off");
    await settle();
    if (native) {
      expect(m.links()).toHaveLength(0);
      expect(m.eris.getAttribute("data-link-windows")).toBe("notes");
      expect(m.claude.getAttribute("data-link-windows")).toBe("local:claude");
      expect(m.claude.hasAttribute("data-link-round")).toBe(true);
    } else {
      expect(m.links()).toHaveLength(2);
      for (const link of m.links())
        expect(link.querySelector("path")?.hasAttribute("d")).toBe(true);
    }
    // Resting, Eris links nothing; done, Claude Code neither.
    m.host.querySelector(".eris")?.classList.add("is-resting");
    m.store.set({ localRuns: [{ ...running, state: "done" } as LocalAgentRun] });
    await settle();
    expect(m.links()).toHaveLength(0);
    expect(m.eris.hasAttribute("data-link-windows")).toBe(false);
    expect(m.claude.hasAttribute("data-link-windows")).toBe(false);
  });

  it("desk_shell_talk_link_off_hides_them_and_hover_is_the_default", async () => {
    const m = mounted(false);
    m.store.set({ localRuns: [running] });
    await settle();
    expect(m.links()).toHaveLength(1);
    m.settings.set(LINK, "off");
    await settle();
    expect(m.links()).toHaveLength(0);
    expect(linkMode(undefined)).toBe("hover");
    const manifest = JSON.parse(
      readFileSync(join(import.meta.dirname, "../../../../apps/shell/app.json"), "utf8"),
    );
    expect(manifest.contributes.settings[LINK].default).toBe("hover");
  });
});
