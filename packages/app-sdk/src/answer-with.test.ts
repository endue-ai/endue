import { describe, expect, it } from "vitest";
import { fitShown, focusOfBoxes, gistOf } from "./answer-with";
import { answerWith, defineUiApp } from "./index";
import { createTestHost } from "./testing/index";

const VIEW = { width: 800, height: 600 };
const answers = (host: ReturnType<typeof createTestHost>) =>
  host.calls.filter((c) => c.method === "cmd.answer").map((c) => c.params);

describe("answerWith (ADR 0760)", () => {
  it("sends where the answer lies and one line of it beside the result", async () => {
    const host = createTestHost({ appId: "endue.mail" });
    const ctx = await defineUiApp(
      {
        mount(ctx) {
          ctx.commands.on("endue.mail.find", () =>
            answerWith(
              { messages: 2 },
              {
                focus: { regions: [{ x: 0, y: 40, width: 300, height: 48, kind: "read" }] },
                gist: "2 found",
              },
            ),
          );
        },
      },
      host.transport,
    );
    await ctx.bridge.call("cmd.register", { id: "endue.mail.find", title: "Find" });
    expect(await host.invoke("endue.mail.find", {})).toEqual({ messages: 2 });
    expect(answers(host)).toEqual([
      {
        invocationId: expect.any(String),
        result: { messages: 2 },
        focus: { regions: [{ x: 0, y: 40, width: 300, height: 48, kind: "read" }] },
        gist: "2 found",
      },
    ]);
  });

  it("answers the desk's request by name with the result alone", async () => {
    const host = createTestHost({ appId: "endue.mail" });
    await defineUiApp(
      {
        mount(ctx) {
          ctx.commands.on("endue.mail.find", () => answerWith(3, { gist: "3 found" }));
        },
      },
      host.transport,
    );
    expect(await host.command("endue.mail.find", {})).toBe(3);
  });

  it("drops what does not fit the contract and keeps the answer", async () => {
    const host = createTestHost({ appId: "endue.notes" });
    const ctx = await defineUiApp(
      {
        mount(ctx) {
          ctx.commands.on("endue.notes.append", () =>
            answerWith(undefined, {
              focus: {
                surface: "Main",
                regions: [{ x: -10, y: 5, width: 0, height: 20, kind: "write" }],
              },
              gist: "added",
            }),
          );
        },
      },
      host.transport,
    );
    await ctx.bridge.call("cmd.register", { id: "endue.notes.append", title: "Append" });
    expect(await host.invoke("endue.notes.append", {})).toBeUndefined();
    expect(answers(host)).toEqual([{ invocationId: expect.any(String) }]);
  });
});

describe("focus and gist", () => {
  it("keeps the parts of boxes that show, the first eight", () => {
    const boxes = [
      { x: -20, y: 10, width: 100, height: 20 },
      { x: 0, y: 590, width: 100, height: 40 },
      { x: 0, y: 700, width: 100, height: 20 },
      null,
      ...Array.from({ length: 10 }, (_, i) => ({ x: 10, y: i * 30, width: 50.4, height: 20.6 })),
    ];
    const focus = focusOfBoxes(boxes, "read", VIEW, "main");
    expect(focus?.surface).toBe("main");
    expect(focus?.regions).toHaveLength(8);
    expect(focus?.regions.slice(0, 3)).toEqual([
      { x: 0, y: 10, width: 80, height: 20, kind: "read" },
      { x: 0, y: 590, width: 100, height: 10, kind: "read" },
      { x: 10, y: 0, width: 50, height: 21, kind: "read" },
    ]);
    expect(focusOfBoxes([{ x: 900, y: 0, width: 10, height: 10 }], "read", VIEW)).toBeUndefined();
  });

  it("makes one line of at most forty characters", () => {
    expect(gistOf("  3 events\n tomorrow ")).toBe("3 events tomorrow");
    expect(gistOf("")).toBeUndefined();
    expect(gistOf(7)).toBeUndefined();
    const long = gistOf("가".repeat(60));
    expect(long && [...long]).toHaveLength(40);
    expect(long?.endsWith("…")).toBe(true);
  });

  it("sends a gist only beside a result", () => {
    expect(fitShown({ gist: "saved" }, false)).toEqual({});
    expect(fitShown({ gist: "saved" }, true)).toEqual({ gist: "saved" });
    expect(fitShown(undefined, true)).toEqual({});
  });

  it("keeps another app's window by its number, never with a surface (ADR 0792)", () => {
    const regions = [{ x: 610, y: 12, width: 64, height: 28, kind: "write" as const }];
    expect(fitShown({ focus: { window: 4182, regions } }, true)).toEqual({
      focus: { window: 4182, regions },
    });
    expect(fitShown({ focus: { window: 4182, surface: "panel", regions } }, true)).toEqual({
      focus: { window: 4182, regions },
    });
    expect(fitShown({ focus: { window: -1, regions } }, true)).toEqual({ focus: { regions } });
    expect(fitShown({ focus: { window: 1.5, surface: "panel", regions } }, true)).toEqual({
      focus: { surface: "panel", regions },
    });
  });
});
