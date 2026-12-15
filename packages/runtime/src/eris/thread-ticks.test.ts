// Where in a window her work lies, from outside it (ADR 0760): ticks in the margin beside the
// regions of the latest answer, dots beside those read before, on the side facing her, and none
// where another window lies in the margin.
import { describe, expect, it } from "vitest";
import { drawTicks, MARGIN, type Region, ticksOf } from "./thread-ticks";

const frame = { x: 400, y: 100, w: 300, h: 400 };
/** The app's box: under a 36 px title bar. */
const body = { x: 401, y: 136, w: 298, h: 363 };
const read = (y: number, height: number): Region => ({
  x: 10,
  y,
  width: 200,
  height,
  kind: "read",
});

describe("the marks in a window's margin", () => {
  it("ticks beside each region, outside the frame on the side that faces her", () => {
    const left = ticksOf(frame, body, { x: 100 }, [read(20, 30)], [], []);
    expect(left).toEqual([{ x: 400 - MARGIN, from: 156, to: 186, kind: "read", now: true }]);
    const right = ticksOf(frame, body, { x: 1200 }, [read(20, 30)], [], []);
    expect(right[0]?.x).toBe(700 + MARGIN);
  });

  it("keeps a tick inside the app's box, at least a few pixels long, and drops one wholly out", () => {
    const [cut] = ticksOf(frame, body, { x: 0 }, [read(340, 100)], [], []);
    expect([cut?.from, cut?.to]).toEqual([476, 499]);
    const [short] = ticksOf(frame, body, { x: 0 }, [read(50, 1)], [], []);
    expect((short?.to ?? 0) - (short?.from ?? 0)).toBe(6);
    expect(ticksOf(frame, body, { x: 0 }, [read(500, 20)], [], [])).toEqual([]);
  });

  it("marks what she read before as dots, and nothing where another window lies in the margin", () => {
    const write: Region = { ...read(100, 20), kind: "write" };
    const marks = ticksOf(frame, body, { x: 0 }, [write], [read(20, 30)], []);
    expect(marks.map((t) => [t.kind, t.now])).toEqual([
      ["read", false],
      ["write", true],
    ]);
    // A window to the left whose edge reaches into the margin beside the first region only.
    const beside = { x: 200, y: 150, w: 197, h: 40 };
    const left = ticksOf(frame, body, { x: 0 }, [write], [read(20, 30)], [beside]);
    expect(left.map((t) => t.now)).toEqual([true]);
  });

  it("draws a tick as a short line and a dot as a dot, in the thread's colour", () => {
    const calls: string[] = [];
    const pen = new Proxy(
      {},
      {
        get:
          (_t, name) =>
          (...args: unknown[]) =>
            calls.push(`${String(name)}(${args.join(",")})`),
        set: (_t, name, value) => {
          calls.push(`${String(name)}=${value}`);
          return true;
        },
      },
    ) as Parameters<typeof drawTicks>[0];
    drawTicks(
      pen,
      ticksOf(frame, body, { x: 0 }, [read(20, 30)], [read(100, 10)], []),
      [200, 160, 60],
    );
    expect(calls).toContain("moveTo(393,156)");
    expect(calls).toContain("lineTo(393,186)");
    expect(calls.filter((c) => c.startsWith("arc("))).toHaveLength(1);
    expect(calls).toContain("lineWidth=2");
  });
});
