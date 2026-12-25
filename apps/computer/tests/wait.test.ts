// Waiting for something to appear (ADR 0898): a control, a window or an app, looked for often and
// answered as soon as it is there; gone waits the other way; a wait that ends says it did not come.
import { describe, expect, it } from "vitest";
import { runningApps } from "../ui/apps.js";
import { findingTools } from "../ui/finding.js";
import { createViews } from "../ui/views.js";
import { APPS } from "./harness";

const BUTTON = {
  path: [0, 3],
  role: "AXButton",
  title: "다운로드 완료",
  frame: { x: 700, y: 440, width: 40, height: 20 },
  enabled: true,
  focused: false,
  actions: ["AXPress"],
};
const WINDOW = { id: 31, pid: 530, app: "TextEdit", title: "Export", layer: 0, onScreen: true };

/** The tools over a desk whose clock moves only while they wait; `then` is what is there by then. */
function waiting(then: (seconds: number) => { elements?: unknown[]; windows?: unknown[] }) {
  let time = 1_000_000;
  const start = time;
  const calls: string[] = [];
  const see = async (method: string, params: Record<string, unknown> = {}) => {
    calls.push(`${method}${params.depth ? " deep" : ""}`);
    const now = then((time - start) / 1000);
    if (method === "computer.apps.list")
      return { apps: now.windows?.length === 0 ? APPS.slice(0, 1) : APPS };
    if (method === "computer.windows") return { windows: now.windows ?? [], displays: [] };
    return { pid: 412, elements: now.elements ?? [] };
  };
  const view = createViews(async () => ({ x: 0, y: 0, width: 1440, height: 900 }));
  const tools = findingTools({
    see,
    tell: () => see,
    view,
    narrow: () => false,
    ...runningApps(see),
    now: () => time,
    pause: async (ms) => {
      time += ms;
    },
  });
  return { tools, calls, view, waited: () => (time - start) / 1000 };
}

describe("wait", () => {
  it("answers as soon as the control is there, for the next click to press", async () => {
    const { tools, view } = waiting((s) => ({ elements: s >= 1.2 ? [BUTTON] : [] }));
    const found = await tools.wait({ title: "완료", role: "button" }, undefined);
    expect(found).toEqual({
      found: true,
      waited: 1.2,
      elements: [
        {
          element: { pid: 412, path: [0, 3], role: "AXButton" },
          label: "다운로드 완료",
          at: { x: 500, y: 500 },
          actions: ["AXPress"],
        },
      ],
    });
    const ref = { element: { pid: 412, path: [0, 3] } };
    expect(view(undefined).seen.ref(ref)).toMatchObject({ title: "다운로드 완료" });
  });

  it("gives up after its seconds, ten unless she says, thirty at most", async () => {
    for (const [seconds, most] of [
      [undefined, 10],
      [3, 3],
      [600, 30],
      [0, 1],
    ] as const) {
      const { tools, waited } = waiting(() => ({}));
      const answer = await tools.wait({ title: "Never", seconds }, undefined);
      expect(answer).toMatchObject({ found: false, hint: expect.stringMatching(/look/) });
      expect(waited()).toBeGreaterThanOrEqual(most);
      expect(waited()).toBeLessThan(most + 1);
    }
  });

  it("waits until something is gone", async () => {
    const { tools } = waiting((s) => ({ elements: s < 2 ? [BUTTON] : [] }));
    await expect(tools.wait({ title: "완료", gone: true }, undefined)).resolves.toEqual({
      gone: true,
      waited: 2.1,
    });
    const stays = waiting(() => ({ elements: [BUTTON] }));
    await expect(
      stays.tools.wait({ title: "완료", gone: true, seconds: 1 }, undefined),
    ).resolves.toMatchObject({ gone: false, hint: "It is still there." });
  });

  it("waits for a window by its title, and for an app that is still opening", async () => {
    const { tools } = waiting((s) => ({ windows: s >= 0.6 ? [WINDOW] : [] }));
    await expect(tools.wait({ window: "export" }, undefined)).resolves.toEqual({
      found: true,
      waited: 0.6,
      window: { window: 31, app: "TextEdit", title: "Export" },
    });
    // TextEdit is not running at first: that is what the wait is for, not a failure.
    const opening = waiting((s) => ({ windows: s >= 0.9 ? [WINDOW] : [] }));
    await expect(opening.tools.wait({ app: "TextEdit" }, undefined)).resolves.toMatchObject({
      found: true,
      waited: 0.9,
    });
    const hidden = waiting(() => ({ windows: [{ ...WINDOW, onScreen: false }] }));
    await expect(
      hidden.tools.wait({ window: "Export", seconds: 1 }, undefined),
    ).resolves.toMatchObject({ found: false });
  });

  it("asks what to wait for, and lets a real failure through", async () => {
    const { tools } = waiting(() => ({}));
    await expect(tools.wait({}, undefined)).rejects.toThrow(/what to wait for/);
    await expect(tools.wait({ gone: true, seconds: 3 }, undefined)).rejects.toThrow(/what to wait/);
    const broken = waiting(() => {
      throw new Error("computer.windows needs the Screen Recording permission");
    });
    await expect(broken.tools.wait({ window: "x" }, undefined)).rejects.toThrow(/permission/);
  });
});

describe("find", () => {
  it("looks deeper when the first levels hold nothing", async () => {
    const { tools, calls } = waiting(() => ({}));
    await expect(tools.find({ title: "Buy" }, undefined)).resolves.toMatchObject({
      elements: [],
      hint: expect.stringMatching(/look/),
    });
    expect(calls).toEqual(["computer.ax.find", "computer.ax.find deep"]);
    const near = waiting(() => ({ elements: [BUTTON] }));
    await near.tools.find({ title: "완료" }, undefined);
    expect(near.calls.filter((c) => c.startsWith("computer.ax.find"))).toEqual([
      "computer.ax.find",
    ]);
  });
});
