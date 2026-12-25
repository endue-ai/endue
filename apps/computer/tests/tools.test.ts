// Eris's tools map to computer.* (ADR 0088, ADR 0123): each act carries the invocation it serves,
// so the core holds it as her act; the scope is the person's app list; reads only read.
import { describe, expect, it } from "vitest";
import { explain } from "../ui/explain.js";
import { mount, on, partly, StubError } from "./harness";

describe("the tools", () => {
  it("map to computer.*, every act naming Eris's invocation", async () => {
    const { invokeAs, computer } = await mount();
    const acts: Array<[string, Record<string, unknown>, string, Record<string, unknown>]> = [
      ["click", on(120, 340), "computer.input.click", { x: 120, y: 340, count: 1 }],
      [
        "click",
        { element: { pid: 412, path: [0, 3], role: "AXButton" } },
        "computer.ax.perform",
        { element: { pid: 412, path: [0, 3], role: "AXButton" }, action: "press" },
      ],
      ["type", { text: "안녕하세요" }, "computer.input.type", { text: "안녕하세요" }],
      // What she says an act costs goes with it, whichever way it acts.
      [
        "click",
        { element: { pid: 412, path: [0, 3], role: "AXButton" }, costs: "send" },
        "computer.ax.perform",
        {
          element: { pid: 412, path: [0, 3], role: "AXButton" },
          action: "press",
          costs: "send",
        },
      ],
      [
        "click",
        { ...on(120, 340), costs: "pay" },
        "computer.input.click",
        { x: 120, y: 340, count: 1, costs: "pay" },
      ],
      [
        "control",
        { element: { pid: 412, path: [0, 3], role: "AXRow" }, action: "pick", costs: "delete" },
        "computer.ax.perform",
        { element: { pid: 412, path: [0, 3], role: "AXRow" }, action: "pick", costs: "delete" },
      ],
      [
        "type",
        { text: "안녕\n", costs: "send" },
        "computer.input.type",
        { text: "안녕\n", costs: "send" },
      ],
      [
        "keys",
        { keys: "cmd+e", costs: "delete" },
        "computer.input.keys",
        { keys: ["cmd+e"], costs: "delete" },
      ],
      [
        "drag",
        { from: on(10, 20), to: on(30, 40), costs: "move" },
        "computer.input.drag",
        { from: { x: 10, y: 20 }, to: { x: 30, y: 40 }, costs: "move" },
      ],
      ["keys", { keys: ["cmd+t", "cmd+l"] }, "computer.input.keys", { keys: ["cmd+t", "cmd+l"] }],
      ["keys", { keys: "return" }, "computer.input.keys", { keys: ["return"] }],
      // A list written out as text is the list; a bracket alone is the key it names.
      ["keys", { keys: '["cmd+t"]' }, "computer.input.keys", { keys: ["cmd+t"] }],
      ["keys", { keys: "[" }, "computer.input.keys", { keys: ["["] }],
      ["keys", { keys: '["cmd+t", 1]' }, "computer.input.keys", { keys: ['["cmd+t", 1]'] }],
      ["scroll", { dy: 3 }, "computer.input.scroll", { dx: 0, dy: 3 }],
      [
        "scroll",
        { ...on(720, 450), dy: -2 },
        "computer.input.scroll",
        { at: { x: 720, y: 450 }, dx: 0, dy: -2 },
      ],
      ["move", on(10, 20), "computer.input.move", { x: 10, y: 20 }],
      [
        "drag",
        { from: on(10, 20), to: on(30, 40) },
        "computer.input.drag",
        { from: { x: 10, y: 20 }, to: { x: 30, y: 40 } },
      ],
      ["quit", { app: "TextEdit" }, "computer.apps.quit", { pid: 530 }],
      ["force-quit", { app: "textedit" }, "computer.apps.quit", { pid: 530, force: true }],
      [
        "plan",
        {
          app: "TextEdit",
          steps: [{ window: 9, act: "close" }, { keys: "cmd+n" }, { text: "hi" }],
        },
        "computer.plan",
        { pid: 530, steps: [{ window: 9, act: "close" }, { keys: ["cmd+n"] }, { text: "hi" }] },
      ],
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

  it("takes an app's front window on the screen, past one Accessibility cannot reach (ADR 0476)", async () => {
    const at = (id: number, onScreen: boolean, width = 800) => ({
      id,
      pid: 412,
      app: "Safari",
      bundleId: "com.apple.Safari",
      bounds: { x: 100, y: 100, width, height: 600 },
      layer: 0,
      onScreen,
    });
    const tried: unknown[] = [];
    const { host } = await mount({
      handlers: partly({
        // On another Space, a helper with no size, one Accessibility cannot reach, the real one.
        "computer.windows": () => ({
          displays: [],
          windows: [at(30, false), at(31, true, 0), at(32, true), at(33, true)],
        }),
        "computer.windows.act": (p: Record<string, unknown>) => {
          tried.push(p.window);
          if (p.window === 32)
            throw new StubError("not_found", "Safari does not show window 32 to Accessibility");
          if (p.window === 40) throw new StubError("not_found", "there is no window 40");
          return { summary: `${p.act} (window ${p.window})` };
        },
      }),
    });
    const run = (id: string, args: Record<string, unknown>) =>
      host.answered(`endue.computer.${id}`, args);
    const placed = await run("place", { app: "Safari", place: "fill" });
    expect(placed.result).toEqual({ summary: "frame (window 33)" });
    expect(tried).toEqual([32, 33]);
    // A restore takes the window off the screen first.
    await run("window", { app: "Safari", act: "restore" });
    expect(tried.at(-1)).toBe(30);
    // A window named by its id is the only one tried, and any other failure is hers to read.
    await expect(run("window", { window: 32, act: "close" })).rejects.toThrow(/Accessibility/);
    await expect(run("window", { window: 40, act: "close" })).rejects.toThrow(/no window 40/);
    expect(tried.slice(3)).toEqual([32, 40]);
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
    // Nobody's request: the person's own look from the palette holds no act of hers to it.
    expect(computer("computer.ax.tree")[0]?.params).toEqual({
      depth: 20,
      nodes: 300,
      scope: { permission: "computer:see" },
    });
    expect(computer("computer.screenshot")[0]?.params).toMatchObject({
      maxWidth: 1280,
      maxHeight: 800,
    });
    expect(seen.app).toEqual({ name: "Safari", bundleId: "com.apple.Safari", pid: 412 });
    expect(seen.elements[1]).toBe("Button @97,236: Send");
    expect(seen.image).toBe("iVBORw0KGgo=");
    const acting =
      /^computer\.(input\.|ax\.perform|apps\.(launch|activate|hide|quit)|volumes\.eject|trash|stop|do)/;
    expect(calls.filter((c) => acting.test(c.method))).toEqual([]);
  });

  it("say what uses the most of the computer, and end only an app that runs (ADR 0931)", async () => {
    const { host, computer } = await mount();
    expect(await host.invoke("endue.computer.busy", { limit: 3 })).toEqual({
      apps: [{ name: "TextEdit", pid: 530, cpu: 180.4, memoryMb: 3072, processes: 3 }],
      cores: 10,
    });
    expect(computer("computer.apps.usage")[0]?.params).toEqual({
      limit: 3,
      scope: { permission: "computer:see" },
    });
    // No app the scope reaches, on a system that does not tell its cores.
    const idle = await mount({ handlers: partly({ "computer.apps.usage": () => ({ apps: [] }) }) });
    expect(await idle.host.invoke("endue.computer.busy", {})).toEqual({ apps: [] });
    await expect(host.invoke("endue.computer.force-quit", { app: "Safar" })).rejects.toThrow(
      "Safar is not running.",
    );
    expect(computer("computer.apps.quit")).toHaveLength(0);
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
    await invokeAs("agent:eris", "endue.computer.click", on(1, 2));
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
    const answer = await host.invoke("endue.computer.click", on(5, 6));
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
    // Her request alone was: there is nothing to resume.
    const request = new StubError("cancelled", "the person stopped this request");
    expect(explain(request)).toMatch(/^The person stopped this request/);
    const refused = new StubError("permission_denied", "the person did not approve agent:eris's");
    expect(explain(refused)).toMatch(/did not approve/);
    const os = new StubError("permission_denied", "needs the Accessibility permission");
    expect(explain(os)).toMatch(/Computer page/);
    expect(explain(new StubError("unsupported", "no driver"))).toMatch(/not available/);
    const mac = new StubError("unsupported", "computer use is available on macOS only for now");
    expect(explain(mac)).toBe("Computer use is not available on this computer.");
    // One thing this computer lacks is not all of it.
    const words = "this system has no text recognition of its own";
    expect(explain(new StubError("unsupported", words))).toBe(words);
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
