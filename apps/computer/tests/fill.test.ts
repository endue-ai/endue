// Working behind the person (ADR 0830): fill puts text into a field by its element through
// computer.ax.set, without keys or the pointer, and answers the text before and after, which its
// undo puts back; look at an app that is not in front pictures that app's own window and says it is
// behind; a click that brought an app forward over the person's names the app to give back.
import { describe, expect, it } from "vitest";
import { APPS, mount } from "./harness";

const FIELD = { pid: 530, path: [0, 1], role: "AXTextField" };
const field = (value: string) => ({
  path: [0, 1],
  role: "AXTextField",
  title: "Amount",
  value,
  frame: { x: 260, y: 200, width: 120, height: 22 },
  enabled: true,
  focused: false,
  actions: [],
});

describe("working behind the person", () => {
  it("fill sets a field by its element, and its undo puts the text back", async () => {
    const { host, invokeAs, computer } = await mount({
      handlers: {
        "computer.ax.tree": () => ({
          pid: 530,
          app: APPS[1],
          nodes: [field("0")],
          truncated: false,
        }),
      },
    });
    const invocationId = await invokeAs("agent:eris", "endue.computer.fill", {
      element: FIELD,
      text: "12,400",
    });
    expect(computer("computer.ax.set")[0]?.params).toEqual({
      element: FIELD,
      value: "12,400",
      invocationId,
      scope: { permission: "computer:control" },
    });
    expect(computer("computer.input.type")).toHaveLength(0);
    expect(computer("computer.input.click")).toHaveLength(0);

    const filled = await host.answered("endue.computer.fill", { element: FIELD, text: "31" });
    expect(filled.result).toMatchObject({ before: "0", after: "31" });

    await host.answered("endue.computer.unfill", {
      args: { element: FIELD, text: "31" },
      result: { before: "0", after: "31" },
    });
    expect(computer("computer.ax.set").at(-1)?.params).toEqual({
      element: FIELD,
      value: "0",
      scope: { permission: "computer:control" },
    });
  });

  it("look at an app behind the person's pictures its own window and says so", async () => {
    const { host, computer } = await mount({
      handlers: {
        "computer.windows": () => ({
          displays: [],
          windows: [
            {
              id: 21,
              pid: 412,
              app: "Safari",
              bounds: { x: 0, y: 0, width: 800, height: 600 },
              layer: 0,
              onScreen: true,
            },
            {
              id: 22,
              pid: 530,
              app: "TextEdit",
              bounds: { x: 0, y: 0, width: 600, height: 500 },
              layer: 0,
              onScreen: true,
            },
          ],
        }),
      },
    });
    const looked = await host.answered("endue.computer.look", { app: "TextEdit" });
    expect(computer("computer.screenshot").at(-1)?.params).toMatchObject({
      target: { window: 22 },
    });
    expect(looked.result).toMatchObject({ behind: true });
    expect(String((looked.result as Record<string, unknown>).hint)).toMatch(/by element or number/);

    await host.answered("endue.computer.look", { app: "Safari" });
    expect(computer("computer.screenshot").at(-1)?.params).not.toHaveProperty("target");
  });

  it("a click that brought another app forward names the person's app to give back", async () => {
    const { host, invokeAs } = await mount({
      handlers: {
        "computer.input.click": () => ({ summary: "click in TextEdit", events: 3, app: APPS[1] }),
      },
    });
    const invocationId = await invokeAs("agent:eris", "endue.computer.click", { x: 625, y: 333 });
    const answer = host.calls.find(
      (call) => call.method === "cmd.answer" && call.params.invocationId === invocationId,
    );
    expect(answer?.params).toMatchObject({
      result: { personApp: { name: "Safari", bundleId: "com.apple.Safari" } },
    });
    expect(JSON.stringify(answer?.params)).toMatch(/switch back to Safari/);
  });
});
