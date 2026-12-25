// @vitest-environment jsdom
// The desk's own part of a thread to a window outside the desk (ADR 0790): straight from her toward
// where the shell found it, so the overlay goes on along the same line.
import { afterEach, describe, expect, it } from "vitest";
import { emptyState } from "../shell/state";
import { outsideBoxes, outsideWay, RIM } from "./outside-way";
import { waysOf } from "./thread-canvas";
import type { PlacedThread } from "./threads";

/** Lay `el` out at `box` for jsdom, which lays nothing out. */
function at(el: HTMLElement, box: { left: number; top: number; width: number; height: number }) {
  const r = {
    ...box,
    x: box.left,
    y: box.top,
    right: box.left + box.width,
    bottom: box.top + box.height,
  };
  el.getBoundingClientRect = () => ({ ...r, toJSON: () => r }) as DOMRect;
  el.getClientRects = () => [r] as unknown as DOMRectList;
  return el;
}

const thread = (more: Partial<PlacedThread> = {}): PlacedThread => ({
  id: "1:app:os:com.apple.mail",
  task: 1,
  place: "app:os:com.apple.mail",
  kind: "app",
  name: "Mail",
  os: "com.apple.mail",
  colour: "gold",
  phase: "on",
  since: 0,
  level: 1,
  calls: 1,
  lead: true,
  windows: [],
  ...more,
});

describe("the desk's part of a thread that leaves it", () => {
  let shell: HTMLElement | undefined;
  afterEach(() => shell?.remove());

  it("runs straight from her to the nearest point of the window's rim, and none from inside it", () => {
    const from = { x: 100, y: 100 };
    expect(outsideWay(from, { x: 400, y: 50, w: 200, h: 300 })).toEqual({
      from,
      to: { x: 400 - RIM, y: 100 },
      bend: 0,
    });
    expect(outsideWay(from, { x: -500, y: -400, w: 100, h: 100 })?.to).toEqual({
      x: -400 + RIM,
      y: -300 + RIM,
    });
    expect(outsideWay(from, { x: 50, y: 50, w: 100, h: 100 })).toBeUndefined();
  });

  it("takes where the shell found each window from the page into the host's coordinates", () => {
    const host = at(document.createElement("div"), { left: 20, top: 30, width: 800, height: 600 });
    const s = { erisOutside: [{ id: "a", x: 900, y: 40, w: 300, h: 200 }] };
    expect(outsideBoxes(s, host)).toEqual(new Map([["a", { x: 880, y: 10, w: 300, h: 200 }]]));
    expect(outsideBoxes(emptyState("en"), host).size).toBe(0);
  });

  it("is drawn to the window outside the desk, diving under a window it crosses", () => {
    shell = at(document.createElement("div"), { left: 0, top: 0, width: 1440, height: 900 });
    const body = at(document.createElement("div"), { left: 600, top: 40, width: 128, height: 138 });
    body.className = "eris-body";
    shell.append(body);
    document.body.append(shell);
    // Mail's window lies past the desk's right edge; a desk window sits on the way there.
    const mail = thread();
    const outside = new Map([[mail.id, { x: 1500, y: 60, w: 600, h: 400 }]]);
    const boxes = new Map([["w1", { x: 1000, y: 0, w: 200, h: 300 }]]);
    const [way, ...more] = waysOf(shell, boxes, [mail], undefined, outside);
    expect(more).toEqual([]);
    expect(way).toMatchObject({ end: `outside:${mail.id}`, outside: true, bend: 0 });
    expect(way?.from).toEqual({ x: 664, y: 109 });
    expect(way?.to).toEqual({ x: 1500 - RIM, y: 109 });
    expect(way?.dives?.length, "under the desk window in between, and out").toBe(2);
    // A thread that also ends on a desk window stays with that window.
    const both = thread({ windows: ["w1"] });
    expect(waysOf(shell, boxes, [both], undefined, outside)[0]?.end).toBe("w1");
    // Before the shell found it, nothing is drawn toward it.
    expect(waysOf(shell, boxes, [mail])).toEqual([]);
  });
});
