// Eris's tools map to computer.* (ADR 0088, ADR 0123): each act carries the invocation it serves,
// so the core holds it as her act; the scope is the person's app list; reads only read.
import { describe, expect, it } from "vitest";
import { explain } from "../ui/app.js";
import { mount, StubError } from "./harness";

describe("the tools", () => {
  it("map to computer.*, every act naming Eris's invocation", async () => {
    const { invokeAs, computer } = await mount();
    const acts: Array<[string, Record<string, unknown>, string, Record<string, unknown>]> = [
      ["click", { x: 120, y: 340 }, "computer.input.click", { x: 120, y: 340, count: 1 }],
      [
        "click",
        { element: { pid: 412, path: [0, 3], role: "AXButton" } },
        "computer.ax.perform",
        { element: { pid: 412, path: [0, 3], role: "AXButton" }, action: "press" },
      ],
      ["type", { text: "안녕하세요" }, "computer.input.type", { text: "안녕하세요" }],
      ["keys", { keys: ["cmd+t", "cmd+l"] }, "computer.input.keys", { keys: ["cmd+t", "cmd+l"] }],
      ["keys", { keys: "return" }, "computer.input.keys", { keys: ["return"] }],
      ["scroll", { dy: 3 }, "computer.input.scroll", { dx: 0, dy: 3 }],
      ["move", { x: 10, y: 20 }, "computer.input.move", { x: 10, y: 20 }],
      [
        "drag",
        { from: { x: 10, y: 20 }, to: { x: 30, y: 40 } },
        "computer.input.drag",
        { from: { x: 10, y: 20 }, to: { x: 30, y: 40 } },
      ],
      ["quit", { app: "TextEdit" }, "computer.apps.quit", { pid: 530 }],
      ["hide", { app: "TextEdit" }, "computer.apps.hide", { pid: 530 }],
      ["eject", { disk: "installer" }, "computer.volumes.eject", { path: "/Volumes/Installer" }],
      ["empty-trash", {}, "computer.trash.empty", {}],
      ["open", { app: "com.apple.Notes" }, "computer.apps.launch", { bundleId: "com.apple.Notes" }],
      ["open", { app: "textedit" }, "computer.apps.activate", { pid: 530 }],
      ["switch", { app: "530" }, "computer.apps.activate", { pid: 530 }],
    ];
    for (const [tool, args, method, params] of acts) {
      const before = computer(method).length;
      const invocationId = await invokeAs("agent:eris", `endue.computer.${tool}`, args);
      const call = computer(method)[before];
      expect(call, `${tool} ${JSON.stringify(args)}`).toBeDefined();
      expect(call?.params).toEqual({
        ...params,
        invocationId,
        scope: { permission: "computer:control" },
      });
    }
  });

  it("do a verb in an app down its ladder, and list the verbs it has (ADR 0475)", async () => {
    const { invokeAs, computer } = await mount();
    const invocationId = await invokeAs("agent:eris", "endue.computer.do", {
      app: "Safari",
      verb: "go",
      about: "https://endue.ai/docs",
    });
    expect(computer("computer.do")[0]?.params).toEqual({
      app: "com.apple.Safari",
      verb: "go",
      about: "https://endue.ai/docs",
      invocationId,
      scope: { permission: "computer:control" },
    });
    await invokeAs("agent:eris", "endue.computer.do", { app: "com.apple.Music", verb: "next" });
    expect(computer("computer.do")[1]?.params).toMatchObject({ app: "com.apple.Music" });
    await invokeAs("agent:eris", "endue.computer.do", { verb: "tab.new" });
    expect(computer("computer.do")[2]?.params).not.toHaveProperty("app");
    await invokeAs("agent:eris", "endue.computer.verbs", { app: "textedit" });
    expect(computer("computer.verbs")[0]?.params).toEqual({
      app: "com.apple.TextEdit",
      scope: { permission: "computer:see" },
    });
  });

  it("lists windows, places one and closes another by app or id (ADR 0476)", async () => {
    const { host, invokeAs, computer } = await mount();
    const listed = (await host.invoke("endue.computer.windows", {})) as {
      displays: unknown[];
      windows: Array<Record<string, unknown>>;
    };
    expect(listed.displays).toEqual([
      {
        id: 1,
        frame: { x: 0, y: 0, width: 1440, height: 900 },
        work: { x: 0, y: 25, width: 1440, height: 800 },
        main: true,
      },
    ]);
    expect(listed.windows.map((w) => w.window)).toEqual([21, 22]);
    expect(listed.windows[0]).toMatchObject({ app: "Safari", title: "Start Page", display: 1 });
    expect(listed.windows[1]).toMatchObject({ minimized: true });
    const invocationId = await invokeAs("agent:eris", "endue.computer.place", {
      place: "left-half",
    });
    expect(computer("computer.windows.act")[0]?.params).toEqual({
      window: 21,
      act: "frame",
      place: "left-half",
      invocationId,
      scope: { permission: "computer:control" },
    });
    await invokeAs("agent:eris", "endue.computer.place", {
      app: "TextEdit",
      frame: { x: 720, y: 25, width: 720, height: 800 },
    });
    expect(computer("computer.windows.act")[1]?.params).toMatchObject({
      window: 22,
      act: "frame",
      frame: { x: 720, y: 25, width: 720, height: 800 },
    });
    await invokeAs("agent:eris", "endue.computer.window", { window: 22, act: "close" });
    expect(computer("computer.windows.act")[2]?.params).toMatchObject({ window: 22, act: "close" });
  });

  it("open takes a file with a named app, or alone for its default app (ADR 0477)", async () => {
    const { invokeAs, computer } = await mount();
    const invocationId = await invokeAs("agent:eris", "endue.computer.open", {
      file: "/Users/person/Documents/budget.xlsx",
    });
    expect(computer("computer.files.open")[0]?.params).toEqual({
      file: "/Users/person/Documents/budget.xlsx",
      invocationId,
      scope: { permission: "computer:control" },
    });
    await invokeAs("agent:eris", "endue.computer.open", {
      file: "/Users/person/Documents/report.md",
      app: "TextEdit",
    });
    expect(computer("computer.files.open")[1]?.params).toMatchObject({
      file: "/Users/person/Documents/report.md",
      app: "com.apple.TextEdit",
    });
    await invokeAs("agent:eris", "endue.computer.open", {
      file: "/Users/person/Documents/report.md",
      app: "com.microsoft.Word",
    });
    expect(computer("computer.files.open")[2]?.params).toMatchObject({ app: "com.microsoft.Word" });
    expect(computer("computer.apps.launch")).toEqual([]);
  });

  it("reads status for the agent that asked for it", async () => {
    const { invokeAs, computer } = await mount();
    const invocationId = await invokeAs("agent:eris", "endue.computer.status");
    expect(computer("computer.permissions.status").at(-1)?.params).toEqual({
      invocationId,
      scope: { permission: "computer:see" },
    });
  });

  it("look reads the screen and the focused window as elements to click, and only reads", async () => {
    const { host, computer, calls } = await mount();
    const seen = (await host.invoke("endue.computer.look", {})) as {
      app: unknown;
      elements: unknown[];
      image: string;
    };
    expect(computer("computer.ax.tree")[0]?.params).toEqual({
      depth: 8,
      nodes: 300,
      scope: { permission: "computer:see" },
    });
    expect(computer("computer.screenshot")[0]?.params).toMatchObject({
      maxWidth: 1280,
      maxHeight: 800,
    });
    expect(seen.app).toEqual({ name: "Safari", bundleId: "com.apple.Safari", pid: 412 });
    expect(seen.elements[1]).toEqual({
      element: { pid: 412, path: [0, 0], role: "AXButton" },
      label: "Send",
      at: { x: 140, y: 212 },
      actions: ["AXPress"],
    });
    expect(seen.image).toBe("iVBORw0KGgo=");
    const acting =
      /^computer\.(input\.|ax\.perform|apps\.(launch|activate|hide|quit)|volumes\.eject|trash|stop|do)/;
    expect(calls.filter((c) => acting.test(c.method))).toEqual([]);
  });

  it("list the disks to eject, eject one by name and say the Trash's count (ADR 0662)", async () => {
    const { host, invokeAs, computer } = await mount();
    const listed = await host.invoke("endue.computer.volumes", {});
    expect(listed).toEqual({ volumes: [{ name: "Installer", path: "/Volumes/Installer" }] });
    expect(computer("computer.volumes.list")[0]?.params).toEqual({
      scope: { permission: "computer:see" },
    });
    const ejected = await host.invoke("endue.computer.eject", { disk: "/Volumes/Installer" });
    expect(ejected).toEqual({ ejected: { name: "Installer", path: "/Volumes/Installer" } });
    await expect(host.invoke("endue.computer.eject", { disk: "Backup" })).rejects.toThrow(
      /No disk Backup/,
    );
    expect(computer("computer.volumes.eject")).toHaveLength(1);
    await invokeAs("agent:eris", "endue.computer.empty-trash", {});
    expect(computer("computer.trash.empty")).toHaveLength(1);
    expect(await host.invoke("endue.computer.empty-trash", {})).toEqual({
      emptied: true,
      items: 4,
    });
  });

  it("look answers its screenshot as an image the core can lift", async () => {
    const { host } = await mount();
    const seen = (await host.invoke("endue.computer.look", {})) as Record<string, unknown>;
    // The core lifts a top-level string `image` with a `mediaType` it knows (ADR 0466).
    expect(typeof seen.image).toBe("string");
    expect(seen.mediaType).toBe("image/png");
    expect(seen.screen).toMatchObject({ width: 1280 });
    const words = (await host.invoke("endue.computer.look", { screenshot: false })) as Record<
      string,
      unknown
    >;
    expect(words).not.toHaveProperty("image");
    expect(words).not.toHaveProperty("mediaType");
  });

  it("carry the person's app list as their scope", async () => {
    const apps = ["com.apple.Safari"];
    const { invokeAs, computer } = await mount({ settings: { apps } });
    await invokeAs("agent:eris", "endue.computer.click", { x: 1, y: 2 });
    expect(computer("computer.input.click")[0]?.params.scope).toEqual({
      permission: "computer:control",
      apps,
    });
    await invokeAs("agent:eris", "endue.computer.apps");
    expect(computer("computer.apps.list")[0]?.params.scope).toEqual({
      permission: "computer:see",
      apps,
    });
  });

  it("act as the person's own from the palette, and refuse to be another app's deputy", async () => {
    const { host, invokeAs, computer } = await mount();
    const answer = await host.invoke("endue.computer.click", { x: 5, y: 6 });
    expect(answer).toEqual({
      summary: "click left at (5, 6) in Safari",
      app: { name: "Safari", bundleId: "com.apple.Safari", pid: 412 },
    });
    expect(computer("computer.input.click")[0]?.params).toEqual({
      x: 5,
      y: 6,
      count: 1,
      scope: { permission: "computer:control" },
    });
    await invokeAs("example.other", "endue.computer.type", { text: "x" });
    expect(computer("computer.input.type")).toEqual([]);
  });

  it("tell the agent what a failure means", async () => {
    const stopped = new StubError("cancelled", "click: stopped before it started");
    expect(explain(stopped)).toMatch(/stopped computer use/);
    const refused = new StubError("permission_denied", "the person did not approve agent:eris's");
    expect(explain(refused)).toMatch(/did not approve/);
    const os = new StubError("permission_denied", "needs the Accessibility permission");
    expect(explain(os)).toMatch(/Computer page/);
    expect(explain(new StubError("unsupported", "no driver"))).toMatch(/not available/);
  });
});

describe("stop and resume", () => {
  it("lets anyone stop Eris, and only the person let her go on", async () => {
    const { invokeAs, computer, host } = await mount();
    await invokeAs("agent:eris", "endue.computer.stop");
    const control = { permission: "computer:control" };
    expect(computer("computer.stop").map((c) => c.params)).toEqual([{ scope: control }]);
    await invokeAs("agent:eris", "endue.computer.resume");
    expect(computer("computer.stop")).toHaveLength(1);
    await host.invoke("endue.computer.resume");
    await host.settle();
    expect(computer("computer.stop").map((c) => c.params)).toEqual([
      { scope: control },
      { resume: true, scope: control },
    ]);
  });
});
