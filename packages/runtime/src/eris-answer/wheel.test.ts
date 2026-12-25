// @vitest-environment jsdom
// Paging her answers with a scroll (`wheel.ts`): one answer for each swipe or turn of the wheel,
// down and left to the newer one; a long answer, or a table in it, scrolls first and pages nothing
// in that gesture. The odd cases: a trackpad's glide of many small events, a wheel that counts in
// lines, a reversal mid-gesture, shift for sideways, a pinch, a field, one answer, the answer's end
// reached mid-gesture, then a new gesture there, and the place's own answers in Korean on screen.
import { describe, expect, it, vi } from "vitest";
import { emptyState, Store } from "../shell/state";
import { mountErisAnswers } from "./mount";
import { GESTURE_GAP_MS, PAGE_PX, scrolls, wheelPager } from "./wheel";

/** A place with a body that scrolls `room` pixels, at `top`; and a pager over it. */
function place(over: { room?: number; top?: number; pages?: boolean } = {}) {
  document.body.replaceChildren();
  const edge = document.createElement("section");
  const body = document.createElement("div");
  body.style.overflowY = "auto";
  const text = document.createElement("p");
  body.append(text);
  const foot = document.createElement("footer");
  edge.append(body, foot);
  document.body.append(edge);
  const room = over.room ?? 0;
  Object.defineProperty(body, "clientHeight", { configurable: true, value: 200 });
  Object.defineProperty(body, "scrollHeight", { configurable: true, value: 200 + room });
  body.scrollTop = over.top ?? 0;
  let at = 0;
  const went: number[] = [];
  const pager = wheelPager({
    edge,
    go: (step) => {
      went.push(step);
      return true;
    },
    pages: () => over.pages ?? true,
    now: () => at,
  });
  edge.addEventListener("wheel", pager, { passive: false });
  const wheel = (on: Element, init: WheelEventInit, after = 16) => {
    at += after;
    const e = new WheelEvent("wheel", { bubbles: true, cancelable: true, ...init });
    on.dispatchEvent(e);
    return e;
  };
  return { edge, body, text, foot, went, wheel, rest: () => (at += GESTURE_GAP_MS + 1) };
}

describe("paging her answers with a scroll", () => {
  it("goes to the newer answer down or swiping left, the older up or swiping right", () => {
    const p = place();
    p.wheel(p.text, { deltaY: 100 });
    p.rest();
    p.wheel(p.text, { deltaY: -100 });
    p.rest();
    p.wheel(p.foot, { deltaX: 80 });
    p.rest();
    p.wheel(p.foot, { deltaX: -80 });
    expect(p.went).toEqual([1, -1, 1, -1]);
  });

  it("pages once for a trackpad's whole glide, and again for the next swipe", () => {
    const p = place();
    for (let i = 0; i < 40; i++) p.wheel(p.text, { deltaY: 4 + (i % 3) }, 12);
    expect(p.went).toEqual([1]);
    p.rest();
    for (let i = 0; i < 40; i++) p.wheel(p.text, { deltaY: -6 }, 12);
    expect(p.went).toEqual([1, -1]);
  });

  it("waits for a gesture to go far enough, counting a wheel's lines as pixels", () => {
    const p = place();
    p.wheel(p.text, { deltaY: PAGE_PX - 1 });
    expect(p.went).toEqual([]);
    p.wheel(p.text, { deltaY: 1 });
    expect(p.went).toEqual([1]);
    p.rest();
    p.wheel(p.text, { deltaY: -3, deltaMode: 1 });
    p.wheel(p.text, { deltaY: -1, deltaMode: 1 });
    expect(p.went).toEqual([1, -1]);
    // A turn that comes back before it went far enough pages nothing.
    p.rest();
    p.wheel(p.text, { deltaY: 30 });
    p.wheel(p.text, { deltaY: -30 });
    expect(p.went).toEqual([1, -1]);
  });

  it("takes shift and a wheel as sideways, and keeps the desk under it still", () => {
    const p = place({ room: 400 });
    const e = p.wheel(p.text, { deltaY: 100, shiftKey: true });
    expect(p.went).toEqual([1]);
    expect(e.defaultPrevented).toBe(true);
    const outside = vi.fn();
    document.body.addEventListener("wheel", outside);
    p.rest();
    p.wheel(p.foot, { deltaY: 100 });
    expect(outside).not.toHaveBeenCalled();
  });

  it("scrolls a long answer first, and pages at its end with the next gesture only", () => {
    const p = place({ room: 400, top: 0 });
    const down = p.wheel(p.text, { deltaY: 120 });
    expect(down.defaultPrevented).toBe(false);
    expect(p.went).toEqual([]);
    // The answer reaches its end mid-glide: the rest of that glide pages nothing.
    p.body.scrollTop = 400;
    for (let i = 0; i < 20; i++) p.wheel(p.text, { deltaY: 30 }, 12);
    expect(p.went).toEqual([]);
    p.rest();
    p.wheel(p.text, { deltaY: 120 });
    expect(p.went).toEqual([1]);
    // At its top, up pages to the older one; in its middle, up scrolls.
    p.rest();
    p.body.scrollTop = 0;
    p.wheel(p.text, { deltaY: -120 });
    expect(p.went).toEqual([1, -1]);
    p.rest();
    p.body.scrollTop = 150;
    p.wheel(p.text, { deltaY: -120 });
    expect(p.went).toEqual([1, -1]);
  });

  it("over the arrows and dots it pages though the answer scrolls", () => {
    const p = place({ room: 400, top: 100 });
    p.wheel(p.foot, { deltaY: 120 });
    expect(p.went).toEqual([1]);
  });

  it("leaves a sideways table to scroll, a pinch, a field and a single answer alone", () => {
    const p = place();
    const table = document.createElement("div");
    table.style.overflowX = "auto";
    Object.defineProperty(table, "clientWidth", { value: 300 });
    Object.defineProperty(table, "scrollWidth", { value: 900 });
    p.body.append(table);
    p.wheel(table, { deltaX: 120 });
    p.rest();
    const pinch = p.wheel(p.text, { deltaY: 120, ctrlKey: true });
    expect(pinch.defaultPrevented).toBe(false);
    p.rest();
    const field = document.createElement("input");
    p.body.append(field);
    p.wheel(field, { deltaY: 120 });
    expect(p.went).toEqual([]);
    const one = place({ pages: false });
    const e = one.wheel(one.text, { deltaY: 120 });
    expect(one.went).toEqual([]);
    expect(e.defaultPrevented).toBe(false);
  });

  it("tells what can still scroll, up to the place and no further", () => {
    const p = place({ room: 400, top: 0 });
    expect(scrolls(p.text, p.edge, "y", 1)).toBe(true);
    expect(scrolls(p.text, p.edge, "y", -1)).toBe(false);
    expect(scrolls(p.foot, p.edge, "y", 1)).toBe(false);
    expect(scrolls(null, p.edge, "y", 1)).toBe(false);
    p.body.scrollTop = 399.5;
    expect(scrolls(p.text, p.edge, "y", 1)).toBe(false);
  });
});

describe("her answer place, paged with a scroll", () => {
  it("pages through her answers as the arrows do, in Korean too", async () => {
    document.body.replaceChildren();
    const root = document.createElement("div");
    document.body.append(root);
    const commands = new Map<string, (args?: unknown, from?: unknown) => unknown>();
    const ctx = {
      store: new Store(emptyState("ko")),
      wall: () => Date.parse("2026-12-23T10:00:00Z"),
      runtime: {
        commands: {
          define: (id: string, spec: { run: (args?: unknown) => unknown }) => {
            commands.set(id, spec.run);
            return () => commands.delete(id);
          },
          run: () => Promise.resolve(),
        },
      },
    } as never;
    const off = mountErisAnswers(root, ctx);
    const { mountErisCard, CARD } = await import("../eris-card/commands");
    const offCard = mountErisCard(ctx, { call: () => Promise.resolve({}) });
    for (const headline of ["첫 번째 답이에요.", "두 번째 답이에요.", "세 번째 답이에요."])
      await commands.get(CARD)?.(
        { template: "summary", data: { headline } },
        { caller: "agent:eris" },
      );
    const place = root.querySelector<HTMLElement>(".eris-answers");
    const lead = () => place?.querySelector(".ea-body .desk-lead")?.textContent;
    const pos = () => place?.querySelector(".ea-pos")?.textContent;
    expect(lead()).toBe("세 번째 답이에요.");
    const foot = place?.querySelector(".ea-foot") as HTMLElement;
    foot.dispatchEvent(new WheelEvent("wheel", { bubbles: true, cancelable: true, deltaY: -120 }));
    expect(lead()).toBe("두 번째 답이에요.");
    expect(pos()).toBe("2 / 3");
    // Within the same gesture nothing more pages.
    foot.dispatchEvent(new WheelEvent("wheel", { bubbles: true, cancelable: true, deltaY: -120 }));
    expect(pos()).toBe("2 / 3");
    offCard();
    off();
  });
});
