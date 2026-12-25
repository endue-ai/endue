// endue.computer.point (ADR 0635): "where is the Save button?" Eris finds the control in the
// accessibility tree of the app in front (or the app named) and rings its frame over any app for a
// few seconds; with a frame she saw on the screen she rings that. Nothing found rings nothing and
// tells her to look at the screen. It only shows: no act, no approval. A teaching mark (ADR 0787)
// stays, numbered by its step, until endue.computer.clear-marks takes the marks away.
import { describe, expect, it } from "vitest";
import { READS, TOOLS } from "../ui/tools.js";
import { mount, part } from "./harness";

type Host = Awaited<ReturnType<typeof mount>>["host"];

/** The params of every call of `method` the app made. */
const sent = (host: Host, method: string) =>
  host.calls.filter((c) => c.method === method).map((c) => c.params as Record<string, unknown>);

const save = {
  path: [0, 2, 5],
  role: "AXButton",
  title: "Save",
  frame: { x: 812, y: 64, width: 72, height: 28 },
  enabled: true,
  focused: false,
  actions: ["AXPress"],
};

describe("endue.computer.point", () => {
  it("is a tool that only reads", () => {
    expect(TOOLS).toContain("endue.computer.point");
    expect(READS.has("endue.computer.point")).toBe(true);
  });

  it("point finds the control by its title and rings its frame", async () => {
    const { host } = await mount({
      handlers: {
        "computer.ax.find": () => ({ pid: 412, elements: [save] }),
        "computer.point": (p) => ({ seconds: p.seconds ?? 4 }),
      },
    });
    const answer = (await host.invoke("endue.computer.point", {
      title: "Save",
      role: "button",
      caption: "저장 버튼은 여기 있어요",
    })) as Record<string, unknown>;
    expect(sent(host, "computer.ax.find")[0]).toEqual({
      role: "button",
      title: "Save",
      limit: 1,
      scope: { permission: "computer:see" },
    });
    expect(sent(host, "computer.point")).toEqual([
      {
        frame: save.frame,
        caption: "저장 버튼은 여기 있어요",
        scope: { permission: "computer:see" },
      },
    ]);
    expect(answer).toMatchObject({
      found: true,
      element: { pid: 412, path: [0, 2, 5], role: "AXButton" },
      label: "Save",
      at: { x: 589, y: 87 },
      seconds: 4,
    });
  });

  it("point looks in the app named", async () => {
    const { host } = await mount({
      handlers: {
        "computer.ax.find": () => ({ pid: 530, elements: [save] }),
        "computer.point": () => ({ seconds: 6 }),
      },
    });
    await host.invoke("endue.computer.point", { title: "Save", app: "TextEdit", seconds: 6 });
    expect(sent(host, "computer.ax.find")[0]).toMatchObject({
      root: { pid: 530, path: [] },
      title: "Save",
    });
    expect(sent(host, "computer.point")[0]).toMatchObject({ frame: save.frame, seconds: 6 });
  });

  it("point rings the frame it is given", async () => {
    const { host } = await mount({
      handlers: { "computer.point": () => ({ seconds: 4 }) },
    });
    const frame = { x: 40, y: 600, width: 120, height: 36 };
    const answer = (await host.invoke("endue.computer.point", {
      frame: part(40, 600, 120, 36),
      caption: "Here",
    })) as Record<string, unknown>;
    expect(sent(host, "computer.ax.find")).toEqual([]);
    expect(sent(host, "computer.point")).toEqual([
      { frame, caption: "Here", scope: { permission: "computer:see" } },
    ]);
    expect(answer).toEqual({ found: true, seconds: 4 });
  });

  it("point answers not found with a hint to look at the screen", async () => {
    const { host } = await mount({
      handlers: { "computer.point": () => ({ seconds: 4 }) },
    });
    const answer = (await host.invoke("endue.computer.point", { title: "Export" })) as Record<
      string,
      unknown
    >;
    expect(sent(host, "computer.point")).toEqual([]);
    expect(answer.found).toBe(false);
    expect(String(answer.hint)).toMatch(/endue\.computer\.look/);
    expect(String(answer.hint)).toMatch(/frame/);
  });

  it("point needs a title, a role or a frame", async () => {
    const { host } = await mount();
    await expect(host.invoke("endue.computer.point", {})).rejects.toThrow(/title|frame/);
  });

  it("a teaching mark stays with its step and its note, without seconds", async () => {
    const { host } = await mount({
      handlers: { "computer.point": () => ({ seconds: 0 }) },
    });
    const frame = { x: 412, y: 220, width: 160, height: 32 };
    const answer = (await host.invoke("endue.computer.point", {
      frame: part(412, 220, 160, 32),
      caption: "두 번째: 형식을 고르세요",
      stay: true,
      step: 2,
      seconds: 9,
    })) as Record<string, unknown>;
    expect(sent(host, "computer.point")).toEqual([
      {
        frame,
        caption: "두 번째: 형식을 고르세요",
        stay: true,
        step: 2,
        scope: { permission: "computer:see" },
      },
    ]);
    expect(answer).toEqual({ found: true, stays: true });
  });

  it("clear-marks takes every mark that stays away, and only reads", async () => {
    const { host } = await mount({ handlers: { "computer.point.clear": () => ({}) } });
    expect(TOOLS).toContain("endue.computer.clear-marks");
    expect(READS.has("endue.computer.clear-marks")).toBe(true);
    const answer = await host.invoke("endue.computer.clear-marks", {});
    expect(sent(host, "computer.point.clear")).toEqual([{ scope: { permission: "computer:see" } }]);
    expect(answer).toEqual({ cleared: true });
  });
});
