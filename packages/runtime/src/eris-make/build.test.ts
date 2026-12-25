// @vitest-environment jsdom
// Eris hands a larger app to a coding agent (ADR 0952): no build starts without a ready agent and
// her tool says to offer a smaller app; a build starts with the brief, in its own folder, and the
// person hears which agent and where; a refused result goes back to the agent at most twice; a
// passing one waits for the person's Install, which saves it as hers; a failed, stopped or timed-out
// build says so and offers Try again from here and Discard; and a build that ended while the desk
// was closed shows its card at the start. The fake core answers app.build as the real one does.
import { describe, expect, it, vi } from "vitest";
import app from "../../../../specs/app/v0/app.schema.json";
import contributes from "../../../../specs/app/v0/contributes.schema.json";
import permission from "../../../../specs/app/v0/permission.schema.json";
import apps from "../../../../specs/bridge/v0/apps.schema.json";
import bridge from "../../../../specs/bridge/v0/bridge.schema.json";
import { type SchemaDocument, Schemas } from "../propose/schema";
import { FIXES } from "./build";
import { ask, builder, PAGE, READY, settled } from "./build-fixtures";
import { BUILDS_KEY, type Building, keepBuilds } from "./build-store";
import { MADE_KEY } from "./commands";
import { type App, desk, type File } from "./fixtures";
import { BUILD, BUILD_AGAIN, BUILD_DISCARD, BUILD_INSTALL, MAKE } from "./specs";

const SAVE = `${apps.$id}#/$defs/AppSaveParams`;
const schemas = () =>
  new Schemas([app, contributes, permission, apps, bridge] as unknown as SchemaDocument[]);

describe("Eris hands a larger app to a coding agent", () => {
  it("starts nothing without a ready agent, and her answer offers a smaller app of her own", async () => {
    for (const agents of [[], [{ id: "codex", name: "Codex", program: "/bin/codex" }]]) {
      const b = builder(agents);
      const d = desk([], { answer: b.answer });
      await expect(d.run(BUILD, ask)).rejects.toThrow(/Neither Codex nor Claude Code is installed/);
      await expect(d.run(BUILD, ask)).rejects.toThrow(MAKE);
      expect(b.started).toEqual([]);
    }
    // The one she names, not ready, while the other is: she asks which.
    const b = builder([READY[1]]);
    const d = desk([], { answer: b.answer });
    await expect(d.run(BUILD, { ...ask, agent: "codex" })).rejects.toThrow(
      /Codex is not installed and signed in on this computer; Claude Code is/,
    );
    await expect(d.run(BUILD, { ...ask, prompt: " " })).rejects.toThrow(/prompt is missing/);
  });

  it("starts the first ready agent with the brief and tells the person which agent and where", async () => {
    const b = builder();
    const d = desk([{ id: "local.weather" }], { answer: b.answer });
    const result = await d.run(BUILD, ask);
    expect(result).toMatchObject({ app: "local.weather-2", agent: "Codex", building: true });
    const [params] = b.started;
    expect(params).toMatchObject({ app: "local.weather-2", agent: "codex" });
    expect(params?.again).toBeUndefined();
    expect(params?.seed).toBeUndefined();
    const prompt = String(params?.prompt);
    expect(prompt).toContain("make.json");
    expect(prompt.endsWith("Build a weather app.")).toBe(true);
    expect(d.notices[0]).toMatchObject({
      title: "Codex is building Weather",
      level: "info",
      actions: [
        { label: "Stop", command: "desk.agents.stop", args: { runId: "run-1" } },
        {
          label: "Open folder",
          command: "desk.files.reveal",
          args: { path: "/data/builds/local.weather-2" },
        },
      ],
    });
    expect(String(d.notices[0]?.body)).toContain("may take a while");
    expect(String(d.notices[0]?.body)).toContain("up to twice");
    expect(d.store[BUILDS_KEY]).toMatchObject([{ app: "local.weather-2", runId: "run-1" }]);
    // Nothing is installed while it builds.
    expect(d.saves()).toEqual([]);
  });

  it("hands a refused result back with the reasons at most twice, then tells the person", async () => {
    const b = builder();
    const d = desk([], { answer: b.answer });
    await d.run(BUILD, ask);
    for (let n = 1; n <= FIXES + 1; n += 1) {
      b.end(d, "local.weather", { state: "done", files: [{ path: "make.json", text: "{" }] });
      await settled();
    }
    expect(b.started).toHaveLength(1 + FIXES);
    for (const retry of b.started.slice(1)) {
      expect(retry).toMatchObject({ app: "local.weather", again: true });
      expect(String(retry.prompt)).toContain("The desk's check refused what you wrote last time");
      expect(String(retry.prompt)).toContain("make.json is not JSON");
    }
    const told = d.notices.at(-1);
    expect(told).toMatchObject({
      title: "Weather did not pass the desk's check",
      level: "warning",
      actions: [
        { label: "Try again from here", command: BUILD_AGAIN, args: { app: "local.weather" } },
        { label: "Discard", command: BUILD_DISCARD, args: { app: "local.weather" } },
      ],
    });
    expect(String(told?.body)).toContain("Nothing was installed");
    expect(String(told?.body)).toContain("seven days");
    expect(d.saves()).toEqual([]);
    // Heard again, an end already told is not told twice.
    d.emit({ kind: "run", data: { kind: "done", runId: "run-3" } });
    await settled();
    expect(d.notices.filter((n) => n.title === told?.title)).toHaveLength(1);
  });

  it("says it once when the agent is gone before a refused result can go back to it", async () => {
    const b = builder();
    let gone = false;
    const d = desk([], {
      answer: (method, params) =>
        gone && method === "app.build"
          ? Promise.reject(new Error("Codex is not signed in"))
          : b.answer(method, params),
    });
    await d.run(BUILD, ask);
    gone = true;
    const files = [{ path: "make.json", text: "{" }];
    b.end(d, "local.weather", { state: "done", files });
    await settled();
    const told = d.notices.at(-1);
    expect(told).toMatchObject({ title: "Weather did not pass the desk's check" });
    expect(String(told?.body)).toContain("Codex is not signed in");
    // Heard again, it is neither tried nor told again.
    const before = d.notices.length;
    b.end(d, "local.weather", { state: "done", files });
    await settled();
    expect(d.notices).toHaveLength(before);
  });

  it("a list of builds that could not be read is not written over", async () => {
    const calls: string[] = [];
    let broken = true;
    const kept = [{ app: "local.weather", name: "Weather" }];
    const core = {
      call: async (method: string, params: { value?: unknown }) => {
        calls.push(method);
        if (method === "store.get" && broken) throw new Error("SQLITE_BUSY");
        if (method === "store.set") kept.splice(0, kept.length, ...(params.value as typeof kept));
        return { value: structuredClone(kept) };
      },
    };
    const store = keepBuilds(core as never);
    expect(await store.builds()).toEqual([]);
    const other = { app: "local.todo", name: "Todo" } as Building;
    await expect(store.put(other)).rejects.toThrow("SQLITE_BUSY");
    await expect(store.find({ app: "local.weather" })).rejects.toThrow("SQLITE_BUSY");
    expect(calls).not.toContain("store.set");
    broken = false;
    await store.put(other);
    expect(kept.map((one) => one.app)).toEqual(["local.weather", "local.todo"]);
  });

  it("waits for the person's Install, which saves it as hers; no agent can press it", async () => {
    const b = builder();
    const d = desk([], { answer: b.answer });
    await d.run(BUILD, ask);
    const make = {
      description: "Today's weather in Seoul.",
      permissions: { hosts: ["api.weather.test"] },
      commands: [{ name: "today", title: "Today", readOnly: true }],
    };
    b.end(d, "local.weather", {
      state: "done",
      files: [{ path: "make.json", text: JSON.stringify(make) }, ...PAGE.slice(1)],
    });
    await settled();
    const ready = d.notices.at(-1);
    expect(ready).toMatchObject({
      title: "Weather is ready to install",
      actions: [
        { label: "Install", command: BUILD_INSTALL, args: { app: "local.weather" } },
        { label: "Discard", command: BUILD_DISCARD },
        { label: "Open folder", command: "desk.files.reveal" },
      ],
    });
    expect(String(ready?.body)).toContain("api.weather.test");
    expect(String(ready?.body)).toContain("Commands it answers: 1.");
    expect(d.saves()).toEqual([]);
    await expect(
      d.press(BUILD_INSTALL, { app: "local.weather" }, { caller: "agent:eris" }),
    ).rejects.toThrow(/Only the person/);
    await expect(
      d.press(BUILD_INSTALL, { app: "local.weather" }, { caller: "example.app" }),
    ).rejects.toThrow(/Only the person/);
    const installed = await d.press(BUILD_INSTALL, { app: "local.weather" });
    expect(installed).toMatchObject({ app: "local.weather", installed: true });
    const [save] = d.saves();
    expect(schemas().validate(save, SAVE)).toEqual([]);
    expect(save).toMatchObject({
      manifest: {
        id: "local.weather",
        name: "Weather",
        description: "Today's weather in Seoul.",
        permissions: [{ permission: "net:fetch" }],
      },
    });
    expect(save?.temporary).toBeUndefined();
    expect(d.store[MADE_KEY]).toEqual(["local.weather"]);
    expect(d.ran).toContainEqual(["desk.apps.open", { app: "local.weather" }]);
    expect(b.builds.has("local.weather")).toBe(false);
    expect(d.store[BUILDS_KEY]).toEqual([]);
    expect(d.notices.at(-1)?.title).toBe("Eris made the app Weather. It is in the launcher.");
  });

  it("says plainly how a failed, stopped or timed-out build ended, and Try again goes on in its folder", async () => {
    const b = builder();
    const d = desk([], { answer: b.answer });
    await d.run(BUILD, { ...ask, agent: "claude" });
    b.end(d, "local.weather", { state: "failed", files: [], error: "Usage limit reached\nmore" });
    await settled();
    expect(d.notices.at(-1)).toMatchObject({
      title: "Claude Code stopped with an error while building Weather",
      level: "warning",
    });
    expect(String(d.notices.at(-1)?.body)).toMatch(/^Usage limit reached\. Nothing was installed/);
    expect(b.started).toHaveLength(1);

    await expect(
      d.press(BUILD_AGAIN, { app: "local.weather" }, { caller: "agent:eris" }),
    ).rejects.toThrow(/Only the person/);
    await d.press(BUILD_AGAIN, { app: "local.weather" });
    expect(b.started.at(-1)).toMatchObject({ app: "local.weather", agent: "claude", again: true });
    expect(String(b.started.at(-1)?.prompt)).toContain("Go on from it");
    b.end(d, "local.weather", { state: "stopped", files: [] });
    await settled();
    expect(d.notices.at(-1)).toMatchObject({
      title: "The build of Weather was stopped",
      level: "info",
    });

    await d.press(BUILD_AGAIN, { app: "local.weather", from: "palette" }, { caller: "palette" });
    b.end(d, "local.weather", { state: "timed-out", files: [] });
    await settled();
    expect(d.notices.at(-1)?.title).toBe("The build of Weather took too long");
    expect(String(d.notices.at(-1)?.body)).toContain("It ran 30 minutes");

    await d.press(BUILD_DISCARD, { app: "local.weather" });
    expect(b.builds.has("local.weather")).toBe(false);
    expect(d.store[BUILDS_KEY]).toEqual([]);
    expect(d.notices.at(-1)?.title).toBe("The build of Weather was discarded.");
    expect(d.saves()).toEqual([]);
  });

  it("shows the card of a build that ended while the desk was closed, and forgets one whose folder went", async () => {
    const b = builder();
    const kept = (app: string, runId: string) => ({
      app,
      name: "Weather",
      summary: "A weather app.",
      request: "Build it.",
      agent: "codex",
      runId,
      folder: `/data/builds/${app}`,
      tries: 0,
      seeded: false,
      changed: false,
    });
    b.builds.set("local.weather", { state: "gone", files: PAGE, runId: "run-7", agent: "codex" });
    const d = desk([], {
      answer: b.answer,
      store: { [BUILDS_KEY]: [kept("local.weather", "run-7"), kept("local.swept", "run-2")] },
    });
    await settled();
    expect(d.notices.map((n) => n.title)).toEqual(["Weather is ready to install"]);
    expect(d.store[BUILDS_KEY]).toMatchObject([{ app: "local.weather", told: "run-7" }]);
  });

  it("gives the agent her app as it is under current/ for a new version of it", async () => {
    const b = builder();
    const held: App = {
      id: "local.weather",
      manifest: { id: "local.weather", name: "Weather", version: "0.1.2" },
      files: [{ path: "index.html", text: "<p>old</p>" }],
    };
    const d = desk([held], { answer: b.answer, store: { [MADE_KEY]: ["local.weather"] } });
    await expect(d.run(BUILD, { ...ask, app: "local.other" })).rejects.toThrow(
      /not an app Eris made/,
    );
    await d.run(BUILD, { ...ask, app: "local.weather" });
    const [params] = b.started;
    expect(params).toMatchObject({ app: "local.weather" });
    const seed = params?.seed as File[];
    expect(seed.map((f) => f.path)).toEqual(["app.json", "index.html"]);
    expect(JSON.parse(seed[0]?.text ?? "{}")).toMatchObject({ version: "0.1.2" });
    expect(String(params?.prompt)).toContain("current/ holds the app as it is now");
    b.end(d, "local.weather", { state: "done", files: PAGE });
    await settled();
    await d.press(BUILD_INSTALL, { app: "local.weather" });
    expect(d.notices.at(-1)).toMatchObject({
      title: "Eris changed the app Weather.",
      actions: [{ args: { app: "local.weather", undo: true, changed: true, version: "0.1.2" } }],
    });
  });
});

describe("a built app's page once it opens", () => {
  it("tells the person what it reported, with Undo, and nothing when it is clean", async () => {
    for (const [check, said] of [
      [
        { problems: [{ kind: "error", message: "x is not defined" }], blank: false },
        "x is not defined. ",
      ],
      [{ problems: [], blank: true }, "Its window shows nothing. "],
      [{ problems: [], blank: false }, undefined],
    ] as const) {
      const b = builder();
      const d = desk([], { answer: b.answer, opened: () => check as never });
      await d.run(BUILD, ask);
      b.end(d, "local.weather", { state: "done", files: PAGE });
      await settled();
      await d.press(BUILD_INSTALL, { app: "local.weather" });
      if (!said) {
        await new Promise((resolve) => setTimeout(resolve, 40));
        expect(d.notices.at(-1)?.title).toBe("Eris made the app Weather. It is in the launcher.");
        continue;
      }
      await vi.waitFor(() =>
        expect(d.notices.at(-1)).toMatchObject({
          title: "Weather reported a problem when it opened",
          body: `${said}Ask Eris to fix it, or press Undo.`,
          level: "warning",
          actions: [{ label: "Undo", args: { app: "local.weather", undo: true, changed: false } }],
        }),
      );
    }
  });
});
