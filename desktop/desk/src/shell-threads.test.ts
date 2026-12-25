// Acceptance tests of #1621 (W-13): her threads that leave the desk go to the shell as
// `eris_threads`, and where the shell found each window comes back as its event.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { endsOf, THREADS_EVENT, threadsHost } from "./shell-threads";

const native = vi.hoisted(() => ({ invoke: vi.fn(), listen: vi.fn() }));
vi.mock("./host", () => native);

const SHELL = join(import.meta.dirname, "../shell/src");
const EVENT = readFileSync(join(SHELL, "eris_overlay/outside.rs"), "utf8").match(
  /pub const EVENT: &str = "([^"]+)";/,
)?.[1];

let heard: ((event: { payload: unknown }) => void) | undefined;
const off = vi.fn();

beforeEach(() => {
  vi.resetAllMocks();
  heard = undefined;
  native.listen.mockImplementation(async (event: string, handler: typeof heard) => {
    if (event === THREADS_EVENT) heard = handler;
    return off;
  });
  native.invoke.mockResolvedValue(null);
});

describe("threadsHost", () => {
  it("listens to the event the shell sends", () => {
    expect(EVENT).toBe(THREADS_EVENT);
  });

  it("sends the threads that leave the desk and where she is through eris_threads", () => {
    const report = {
      threads: [
        {
          id: "1:app:os:com.apple.mail",
          colour: "gold" as const,
          level: 0.5,
          app: "com.apple.mail",
        },
      ],
      eris: { x: 720, y: 140 },
      moves: true,
    };
    threadsHost().show(report);
    expect(native.invoke.mock.calls).toEqual([["eris_threads", report]]);
  });

  it("a shell that refuses is no error", async () => {
    native.invoke.mockRejectedValue(new Error("no shell"));
    expect(() => threadsHost().show({ threads: [], eris: null, moves: false })).not.toThrow();
    await Promise.resolve();
  });

  it("hands over the whole ends the shell found, and stops listening", async () => {
    const got: unknown[] = [];
    const stop = threadsHost().placed((ends) => got.push(ends));
    await vi.waitFor(() => expect(heard).toBeDefined());
    heard?.({ payload: { ends: [{ id: "t", x: 1500, y: -20, w: 600, h: 400 }] } });
    heard?.({ payload: null });
    expect(got).toEqual([[{ id: "t", x: 1500, y: -20, w: 600, h: 400 }], []]);
    stop();
    expect(off).toHaveBeenCalled();
  });
});

describe("endsOf", () => {
  it("keeps only ends with an id and a box with some size", () => {
    expect(
      endsOf({
        ends: [
          { id: "a", x: 1, y: 2, w: 3, h: 4 },
          { id: "", x: 1, y: 2, w: 3, h: 4 },
          { id: "b", x: 1, y: 2, w: 0, h: 4 },
          { id: "c", x: "1", y: 2, w: 3, h: 4 },
          { id: "d", x: 1, y: 2, w: 3, h: Number.NaN },
          null,
        ],
      }),
    ).toEqual([{ id: "a", x: 1, y: 2, w: 3, h: 4 }]);
    expect(endsOf({})).toEqual([]);
  });
});
