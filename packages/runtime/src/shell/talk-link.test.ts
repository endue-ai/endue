// @vitest-environment jsdom
// The link from the talk line to the window its next line is about (FT-04, ADR 0407).
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { ManualClock } from "../clock";
import type { SurfacePlacement } from "../modes/types";
import { Settings } from "../settings";
import type { ShellCtx } from "./context";
import { emptyState, Store } from "./state";
import type { TalkAddress } from "./talk-address";
import {
  LINK,
  linkEnds,
  linkMode,
  linkOf,
  mountTalkLink,
  shapeLink,
  strengthOf,
} from "./talk-link";
import { Ticker } from "./ticker";

const cleanups: (() => void)[] = [];
afterEach(() => {
  for (const off of cleanups.splice(0)) off();
  document.body.replaceChildren();
});

/** The link mounted in a shell over Notes (in front) and Files (on desktop 2), Notes addressed. */
function mountLink(native: boolean, lit: () => boolean = () => false) {
  if (native) {
    document.documentElement.classList.add("desk-compositor");
    cleanups.push(() => document.documentElement.classList.remove("desk-compositor"));
  }
  const host = document.createElement("div");
  host.className = "shell";
  document.body.append(host);
  const pill = document.createElement("div");
  host.append(pill);
  pill.getClientRects = () => {
    if (native) throw Error("the native link must reuse the compositor's measurement");
    return [new DOMRect(500, 840, 440, 40)] as unknown as DOMRectList;
  };
  pill.getBoundingClientRect = () => new DOMRect(500, 840, 440, 40);
  const win = (id: string) => ({ id, app: id, x: 0, y: 0, w: 1, h: 1 }) as SurfacePlacement;
  const s = emptyState("en");
  const store = new Store({
    ...s,
    wm: {
      ...s.wm,
      windows: { "1": [win("notes")], "2": [win("files")] },
      front: [{ id: "notes", z: 0, rect: { x: 100, y: 100, w: 400, h: 300 } }],
    },
  } as unknown as typeof s);
  const ticker = new Ticker(new ManualClock());
  const settings = new Settings();
  const ctx = { store, ticker, runtime: { settings } } as unknown as ShellCtx;
  const m = {
    store,
    settings,
    ticker,
    pill,
    address: { kind: "window", id: "notes" } as TalkAddress,
    svg: null as SVGSVGElement | null,
    link: undefined as unknown as ReturnType<typeof mountTalkLink>,
    hidden: () => (native ? !pill.dataset.talkWindow : m.svg?.hasAttribute("hidden")),
    strength: () => (native ? pill.dataset.talkStrength : m.svg?.dataset.strength),
  };
  m.link = mountTalkLink(host, ctx, { pill, address: () => m.address, lit });
  cleanups.push(m.link.dispose, () => ticker.dispose());
  m.svg = host.querySelector<SVGSVGElement>(".talk-link");
  return m;
}

describe("the talk link", () => {
  it("the_link_ends_on_the_windows_border", () => {
    const pill = { x: 500, y: 840, w: 440, h: 40 };
    const window = { x: 100, y: 100, w: 400, h: 300 };
    const { from, to } = linkEnds(pill, window);
    // The ring lies on the window's border: on one of its four edges, inside its span.
    const onX = Math.abs(to.x - window.x) < 0.01 || Math.abs(to.x - window.x - window.w) < 0.01;
    const onY = Math.abs(to.y - window.y) < 0.01 || Math.abs(to.y - window.y - window.h) < 0.01;
    expect(onX || onY).toBe(true);
    expect(to.x).toBeGreaterThanOrEqual(window.x - 0.01);
    expect(to.x).toBeLessThanOrEqual(window.x + window.w + 0.01);
    // The dot lies on the talk line's top edge, which faces the window.
    expect(from.y).toBeCloseTo(pill.y);
  });

  it("it_is_laid_again_only_when_an_end_moved", () => {
    const svg = linkOf(document);
    expect(shapeLink(svg, { x: 0, y: 0 }, { x: 100, y: 50 })).toBe(true);
    const d = svg.querySelector("path")?.getAttribute("d");
    expect(shapeLink(svg, { x: 0, y: 0 }, { x: 100, y: 50 })).toBe(false);
    expect(svg.querySelector("path")?.getAttribute("d")).toBe(d);
    expect(shapeLink(svg, { x: 0, y: 0 }, { x: 120, y: 50 })).toBe(true);
  });

  it("is 60% at rest, whole when lit, and follows desk.shell.talk-link", () => {
    expect(strengthOf("always", false)).toBe("rest");
    expect(strengthOf("always", true)).toBe("full");
    expect(strengthOf("hover", false)).toBe("hidden");
    expect(strengthOf("hover", true)).toBe("full");
    expect(strengthOf("off", true)).toBe("hidden");
  });

  it.each([false, true])(
    "follows the addressed window and its visibility (compositor %s)",
    (native) => {
      const m = mountLink(native);
      m.settings.set(LINK, "always");
      m.link.draw();
      m.ticker.add(() => {});
      expect(m.hidden()).toBe(false);
      expect(m.strength()).toBe("rest");
      if (native) {
        expect(m.pill.dataset.talkWindow).toBe("notes");
        expect(m.svg).toBeNull();
      } else {
        expect(m.svg?.querySelector("path")?.hasAttribute("d")).toBe(true);
      }

      m.address = { kind: "window", id: "files" };
      m.store.set({ focused: "files" });
      expect(m.hidden()).toBe(true);

      m.address = { kind: "window", id: "notes" };
      m.settings.set(LINK, "off");
      m.store.set({ focused: "notes" });
      expect(m.hidden()).toBe(true);
    },
  );

  it("with_no_setting_stored_the_link_mode_is_hover", () => {
    expect(linkMode(undefined)).toBe("hover");
    const manifest = JSON.parse(
      readFileSync(join(import.meta.dirname, "../../../../apps/shell/app.json"), "utf8"),
    );
    expect(manifest.contributes.settings[LINK].default).toBe("hover");
    // Nothing stored: hidden at rest, whole when lit (under the pointer, focused, open or pinned).
    let lit = false;
    const m = mountLink(false, () => lit);
    m.link.draw();
    m.ticker.add(() => {});
    expect(m.hidden()).toBe(true);
    lit = true;
    m.store.set({ focused: "notes" });
    expect(m.hidden()).toBe(false);
    expect(m.strength()).toBe("full");
    // A value someone stored still applies.
    lit = false;
    m.settings.set(LINK, "always");
    m.store.set({ focused: null });
    expect(m.hidden()).toBe(false);
    expect(m.strength()).toBe("rest");
    lit = true;
    m.settings.set(LINK, "off");
    m.store.set({ focused: "notes" });
    expect(m.hidden()).toBe(true);
  });
});
