// Where in another app's window her computer tools read or acted (ADR 0792): finding, pointing,
// pressing and typing answer the elements' frames as regions of the OS window that holds them, in
// points from its top left corner, beside the window's number, so the desk ticks that window's
// margin from outside it. The answer itself is as it was; no window, no focus.
import { describe, expect, it } from "vitest";
import { regionsIn, spotAt, windowAt } from "../ui/focus.js";
import { APPS, mount, on, part } from "./harness";

/** Safari's window in the harness: number 21, at (100, 100), 800 by 600. */
const SAFARI = { x: 100, y: 100, width: 800, height: 600 };

const element = (
  title: string,
  frame: { x: number; y: number; width: number; height: number },
) => ({
  path: [0, 2],
  role: "AXButton",
  title,
  frame,
  enabled: true,
  focused: false,
  actions: ["AXPress"],
});
const send = element("Send", { x: 700, y: 120, width: 60, height: 24 });
const subject = element("Subject", { x: 140, y: 180, width: 400, height: 22 });

describe("where her computer tools worked", () => {
  it("find marks the elements found in their window, and names a single one", async () => {
    const { host } = await mount({
      handlers: { "computer.ax.find": () => ({ pid: 412, elements: [send, subject] }) },
    });
    const found = await host.answered("endue.computer.find", { app: "Safari", role: "button" });
    expect(found.focus).toEqual({
      window: 21,
      regions: [
        { x: 600, y: 20, width: 60, height: 24, kind: "read" },
        { x: 40, y: 80, width: 400, height: 22, kind: "read" },
      ],
    });
    expect(found.gist).toBeUndefined();
    expect(found.result).toMatchObject({ elements: [{ label: "Send" }, { label: "Subject" }] });

    const { host: one } = await mount({
      handlers: { "computer.ax.find": () => ({ pid: 412, elements: [send] }) },
    });
    const only = await one.answered("endue.computer.find", { title: "Send" });
    expect(only.gist).toBe("Send");
  });

  it("point marks what it rings, by title or by the frame she saw", async () => {
    const { host } = await mount({
      handlers: {
        "computer.ax.find": () => ({ pid: 412, elements: [send] }),
        "computer.point": () => ({ seconds: 4 }),
      },
    });
    const named = await host.answered("endue.computer.point", { title: "Send" });
    expect(named.focus).toEqual({
      window: 21,
      regions: [{ x: 600, y: 20, width: 60, height: 24, kind: "read" }],
    });
    expect(named.gist).toBe("Send");
    const seen = await host.answered("endue.computer.point", {
      frame: part(860, 670, 60, 40),
      caption: "Here",
    });
    // Cut to the window: the part outside it is not the window's.
    expect(seen.focus).toEqual({
      window: 21,
      regions: [{ x: 760, y: 570, width: 40, height: 30, kind: "read" }],
    });
    expect(seen.gist).toBe("Here");
  });

  it("a press marks the control it reached, a click its spot, and typing that field", async () => {
    const { host } = await mount({
      handlers: {
        "computer.ax.perform": () => ({
          summary: "AXPress on Send in Safari",
          events: 1,
          app: APPS[0],
          element: send,
        }),
      },
    });
    const pressed = await host.answered("endue.computer.click", {
      element: { pid: 412, path: [0, 2], role: "AXButton" },
    });
    expect(pressed.focus).toEqual({
      window: 21,
      regions: [{ x: 600, y: 20, width: 60, height: 24, kind: "write" }],
    });
    expect(pressed.gist).toBe("Send");
    expect(pressed.result).toMatchObject({ summary: "AXPress on Send in Safari" });

    const clicked = await host.answered("endue.computer.click", on(340, 190));
    expect(clicked.focus).toEqual({
      window: 21,
      regions: [{ x: 234, y: 84, width: 12, height: 12, kind: "write" }],
    });
    expect(clicked.gist).toBeUndefined();
    // Typing goes to a field, marked where the look had it; nothing is marked for any other press.
    const typed = await host.answered("endue.computer.type", { text: "Lunch" });
    expect(typed.focus).toBeUndefined();
    const { host: other } = await mount({
      handlers: {
        "computer.ax.find": () => ({ pid: 412, elements: [{ ...subject, field: true }] }),
      },
    });
    await other.answered("endue.computer.find", { title: "Subject" });
    await other.answered("endue.computer.click", {
      element: { pid: 412, path: [0, 2], role: "AXButton" },
    });
    const into = await other.answered("endue.computer.type", { text: "Lunch" });
    expect(into.focus).toEqual({
      window: 21,
      regions: [{ x: 40, y: 80, width: 400, height: 22, kind: "write" }],
    });
  });

  it("answers alone where no window holds it, or the windows can't be read", async () => {
    const { host } = await mount({
      handlers: { "computer.windows": () => Promise.reject(new Error("no")) },
    });
    await expect(host.answered("endue.computer.click", on(340, 190))).rejects.toThrow(/Look at/);
    await host.answered("endue.computer.look", {});
    const clicked = await host.answered("endue.computer.click", on(340, 190));
    expect(clicked.focus).toBeUndefined();
    expect(clicked.result).toMatchObject({ summary: "click left at (340, 190) in Safari" });
    // Typing before any press marks nothing.
    const { host: fresh } = await mount();
    const typed = await fresh.answered("endue.computer.type", { text: "hi" });
    expect(typed.focus).toBeUndefined();
    const far = await fresh.answered("endue.computer.click", on(1200, 850));
    expect(far.focus).toBeUndefined();
  });
});

describe("the window and the regions", () => {
  const windows = [
    { id: 7, pid: 0, layer: 25, onScreen: true, bounds: { x: 0, y: 0, width: 1440, height: 25 } },
    { id: 30, pid: 530, layer: 0, onScreen: false, bounds: SAFARI },
    { id: 21, pid: 412, layer: 0, onScreen: true, bounds: SAFARI },
    { id: 22, pid: 530, layer: 0, onScreen: true, bounds: SAFARI },
  ];

  it("takes the front ordinary window on screen that holds the middle, of the app when known", () => {
    const frame = { x: 300, y: 300, width: 10, height: 10 };
    expect(windowAt(windows, frame)?.id).toBe(21);
    expect(windowAt(windows, frame, 530)?.id).toBe(22);
    expect(windowAt(windows, { x: 10, y: 5, width: 4, height: 4 })).toBeUndefined();
  });

  it("cuts regions to the window, from its corner, eight at most", () => {
    const many = Array.from({ length: 10 }, (_, i) => ({
      x: 100,
      y: 100 + i * 30,
      width: 50,
      height: 20,
    }));
    expect(regionsIn(SAFARI, many, "read")).toHaveLength(8);
    expect(regionsIn(SAFARI, [{ x: 50, y: 90, width: 100, height: 20 }], "write")).toEqual([
      { x: 0, y: 0, width: 50, height: 10, kind: "write" },
    ]);
    expect(regionsIn(SAFARI, [{ x: 0, y: 0, width: 50, height: 50 }], "read")).toEqual([]);
    expect(spotAt({ x: 10, y: 20 })).toEqual({ x: 4, y: 14, width: 12, height: 12 });
  });
});
