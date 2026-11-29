// @vitest-environment jsdom
// Apps' places while their windows lie in pages of their own (ADR 0201): one group a window in the
// desk's page, led by a stop for the window's chrome, so Shift+Tab out of an app stops at its own
// window's chrome and Tab past it at the next window's, as when the windows lay in the page.
import { afterEach, describe, expect, it } from "vitest";
import { surfaceAnchors } from "./anchors";

/** A window's section named `name`, its body holding app `app`'s section. */
function window(id: string, name: string, app: string) {
  const el = document.createElement("section");
  el.setAttribute("aria-label", name);
  el.innerHTML = `<header><button>a</button></header><div class="body"><div class="desk-surface"
    data-surface="${app}"><div data-surface-host="h" tabindex="-1"></div></div></div>`;
  document.body.append(el);
  return { id, el, body: el.querySelector<HTMLElement>(".body") as HTMLElement };
}

/** The desk page's focus order under `root`: tabbable elements and places, in tree order. */
const order = (root: HTMLElement) =>
  [...root.querySelectorAll<HTMLElement>("[tabindex]")].map(
    (e) =>
      e.getAttribute("aria-label") ?? e.closest("[data-surface]")?.getAttribute("data-surface"),
  );

describe("surface anchors", () => {
  afterEach(() => document.body.replaceChildren());

  it("keep each window's app places in a group of its own, after a stop for its chrome", () => {
    const layer = document.createElement("div");
    document.body.append(layer);
    const anchors = surfaceAnchors(layer);
    const a = window("a", "Notes", "p.a");
    const b = window("b", "Mail", "p.b");
    anchors.hold(a.id, a.el, a.body);
    anchors.hold(b.id, b.el, b.body);
    // Shift+Tab from p.a's place stops at Notes' chrome, not in p.b; Tab past p.a stops at Mail's.
    expect(order(layer)).toEqual(["Notes", "p.a", "Mail", "p.b", "Mail"]);
    expect(a.body.querySelector(".desk-surface")).toBeNull();
  });

  it("keeps one reachable chrome stop after the last app as windows open and close", () => {
    const layer = document.createElement("div");
    document.body.append(layer);
    const anchors = surfaceAnchors(layer);
    const a = window("a", "Notes", "p.a");
    const b = window("b", "Mail", "p.b");
    anchors.hold(a.id, a.el, a.body);
    const lastStop = () => [...layer.querySelectorAll<HTMLElement>('[tabindex="0"]')].at(-1);
    const stop = lastStop();
    expect(order(layer)).toEqual(["Notes", "p.a", "Notes"]);
    stop?.focus();
    anchors.hold(b.id, b.el, b.body);
    expect(lastStop()).toBe(stop);
    expect(document.activeElement).toBe(stop);
    expect(stop?.getAttribute("aria-label")).toBe("Mail");
    b.el.setAttribute("aria-label", "Inbox");
    anchors.hold(b.id, b.el, b.body);
    expect(stop?.getAttribute("aria-label")).toBe("Inbox");
    anchors.drop(b.id);
    expect(order(layer)).toEqual(["Notes", "p.a", "Notes"]);
    anchors.drop(a.id);
    expect(order(layer)).toEqual([]);
  });

  it("name a window's stop as the window is named now", () => {
    const layer = document.createElement("div");
    document.body.append(layer);
    const anchors = surfaceAnchors(layer);
    const a = window("a", "Notes", "p.a");
    anchors.hold(a.id, a.el, a.body);
    a.el.setAttribute("aria-label", "Notes — today");
    anchors.hold(a.id, a.el, a.body);
    expect(order(layer)[0]).toBe("Notes — today");
  });

  it("keep the focus on a place it moves: a session restored it there as the desk started", () => {
    const layer = document.createElement("div");
    document.body.append(layer);
    const anchors = surfaceAnchors(layer);
    const a = window("a", "Notes", "p.a");
    const place = a.body.querySelector<HTMLElement>("[data-surface-host]") as HTMLElement;
    place.focus();
    expect(document.activeElement).toBe(place);
    anchors.hold(a.id, a.el, a.body);
    expect(layer.contains(place)).toBe(true);
    expect(document.activeElement).toBe(place);
  });

  it("make no group for a window without apps, and drop a window's group with it", () => {
    const layer = document.createElement("div");
    document.body.append(layer);
    const anchors = surfaceAnchors(layer);
    const bare = document.createElement("section");
    anchors.hold("bare", bare, bare);
    expect(layer.querySelectorAll(".surface-anchor")).toHaveLength(0);
    const a = window("a", "Notes", "p.a");
    anchors.hold(a.id, a.el, a.body);
    anchors.drop("a");
    expect(layer.querySelectorAll(".surface-anchor")).toHaveLength(0);
  });
});
