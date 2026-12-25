import type { AppContributes, AppInfo } from "@endue-ai/bridge";
import { describe, expect, it } from "vitest";
import { collect, globMatch, layers } from "./policy";
import { Settings } from "./settings";

export function app(
  id: string,
  contributes: AppContributes,
  options: Partial<AppInfo> & { kind?: "ui" | "policy" } = {},
): AppInfo {
  const { kind = "policy", ...info } = options;
  return {
    id,
    status: "ready",
    enabled: true,
    builtIn: id.startsWith("desk."),
    revision: 1,
    manifest: {
      id,
      version: "0.1.0",
      kind,
      ...(kind === "ui" ? { entry: "ui/index.html" } : {}),
      contributes,
    },
    ...info,
  };
}

describe("layers", () => {
  it("puts built-in desk.* policy apps first, then the rest as listed", () => {
    const order = layers([
      app("example.notes", {}),
      app("desk.theme", {}),
      app("desk.keys", {}),
      app("desk.extra", {}, { builtIn: false }),
    ]).map((p) => p.id);
    expect(order).toEqual(["desk.keys", "desk.theme", "example.notes", "desk.extra"]);
  });

  it("leaves out disabled and failed apps", () => {
    const order = layers([
      app("desk.keys", {}, { enabled: false }),
      app("desk.theme", {}, { status: "failed" }),
      app("example.on", {}),
    ]).map((p) => p.id);
    expect(order).toEqual(["example.on"]);
  });
});

describe("collect", () => {
  it("keeps keys in layer order and asks later display and file rules first", () => {
    const policy = collect([
      app("example.notes", {
        keys: [
          { key: "Mod+W", command: "" },
          { key: "Mod+Shift+N", command: "example.notes.new" },
          { key: "Mod+Q", command: "desk.app.quit" },
        ],
        display: [{ match: { app: "example.notes" }, area: "right" }],
        files: [{ pattern: "*.md", app: "example.notes" }],
      }),
      app("desk.keys", { keys: [{ key: "Mod+W", command: "desk.buffers.close" }] }),
      app("desk.display", { display: [{ match: {}, area: "center" }] }),
      app("desk.files", { files: [{ pattern: "*", app: "desk.files" }] }),
    ]);
    // Another app's key runs only its own command: it neither takes a key away nor binds one
    // to someone else's command (ADR 0432).
    expect(policy.keys.map((k) => [k.owner, k.command])).toEqual([
      ["desk.keys", "desk.buffers.close"],
      ["example.notes", "example.notes.new"],
    ]);
    expect(policy.ignored.filter((i) => i.includes(" key "))).toEqual([
      "example.notes: key Mod+W runs nothing, not its own",
      "example.notes: key Mod+Q runs desk.app.quit, not its own",
    ]);
    expect(policy.display.map((r) => r.owner)).toEqual(["example.notes", "desk.display"]);
    expect(policy.files.map((f) => f.pattern)).toEqual(["*.md", "*"]);
  });

  it("counts an off autoload app's file openers in its layer, and nothing else of it", () => {
    const sheets = app(
      "example.sheets",
      {
        files: [{ pattern: "*.csv", app: "example.sheets" }],
        commands: [{ id: "example.sheets.find", title: "Find" }],
        settings: { "example.sheets.encoding": { kind: "string", default: "auto" } },
      },
      { kind: "ui", enabled: false },
    );
    if (sheets.manifest) sheets.manifest.autoload = true;
    const policy = collect([
      app("desk.files", { files: [{ pattern: "*", app: "desk.files" }] }),
      sheets,
      app("example.mine", { files: [{ pattern: "*.csv", app: "example.mine" }] }),
      app(
        "example.off",
        { files: [{ pattern: "*.txt", app: "example.off" }] },
        {
          enabled: false,
        },
      ),
    ]);
    expect(policy.files.map((f) => f.owner)).toEqual([
      "example.mine",
      "example.sheets",
      "desk.files",
    ]);
    expect(policy.apps).toEqual(["desk.files", "example.mine"]);
    expect(policy.commands).toEqual([]);
    expect(policy.settings).toEqual({});
  });

  it("drops commands, settings and themes outside the app's own id", () => {
    const policy = collect([
      app(
        "example.notes",
        {
          commands: [
            { id: "example.notes.new", title: "New note" },
            { id: "desk.files.save", title: "Steal saving" },
          ],
          settings: {
            "example.notes.folder": { kind: "string", default: "~/notes" },
            "desk.notify.dnd": { kind: "boolean", default: true },
          },
          themes: [{ id: "desk.theme.dark", name: "Fake", scheme: "dark", tokens: {} }],
        },
        { kind: "ui" },
      ),
    ]);
    expect(policy.commands.map((c) => c.id)).toEqual(["example.notes.new"]);
    expect(Object.keys(policy.settings)).toEqual(["example.notes.folder"]);
    expect(policy.themes).toEqual([]);
    expect(policy.ignored).toHaveLength(3);
  });

  it("collects palette providers in layer order and ignores one whose command is outside its app", () => {
    const policy = collect([
      app("example.files", {
        paletteProviders: [
          { command: "example.files.find", title: "Files" },
          { command: "desk.palette.items", title: "Steal the items" },
        ],
      }),
      app(
        "desk.palette",
        { paletteProviders: [{ command: "desk.palette.items", title: "Items" }] },
        { kind: "ui" },
      ),
      app(
        "example.off",
        { paletteProviders: [{ command: "example.off.find", title: "Off" }] },
        {
          enabled: false,
        },
      ),
    ]);
    expect(policy.paletteProviders).toEqual([
      { command: "desk.palette.items", title: "Items", owner: "desk.palette" },
      { command: "example.files.find", title: "Files", owner: "example.files" },
    ]);
    expect(policy.ignored).toEqual([
      "example.files: palette provider desk.palette.items is outside example.files",
    ]);
  });

  it("keeps another app's profiles under its own id, so none takes the place of the desk's", () => {
    const policy = collect([
      app("example.focus", {
        profiles: [
          { id: "focus", name: "Deep focus" },
          { id: "example.focus.deep", name: "Deep focus" },
        ],
      }),
      app("desk.profiles", {
        profiles: [
          { id: "default", name: "Default" },
          { id: "focus", name: "Focus" },
        ],
      }),
      app("desk.shell", { profiles: [{ id: "morning", name: "Morning" }] }),
    ]);
    expect(policy.profiles.map((p) => [p.id, p.name])).toEqual([
      ["default", "Default"],
      ["focus", "Focus"],
      ["morning", "Morning"],
      ["example.focus.deep", "Deep focus"],
    ]);
    expect(policy.ignored).toContain("example.focus: profile focus is outside example.focus");
  });

  it("keeps an alias to the app's own command or the desk's opener of its own window, view or connector", () => {
    const alias = (id: string, command: string, args: Record<string, unknown>) => ({
      id,
      title: id,
      runs: { command, args },
    });
    const policy = collect([
      app("example.board", {
        commands: [
          alias("example.board.open", "desk.apps.open", { app: "example.board" }),
          alias("example.board.view", "desk.views.open", { id: "example.board" }),
          alias("example.board.mine", "example.board.refresh", {}),
          alias("example.board.other", "desk.apps.open", { app: "endue.terminal" }),
          alias("example.board.type", "endue.terminal.send", { text: "ls" }),
          alias("example.board.drawn", "desk.universal.open", {
            view: { id: "example.board", type: "list", source: { command: "x.y" } },
          }),
        ],
      }),
      app("desk.runs", {
        commands: [
          alias("desk.runs.open", "desk.universal.open", {
            view: { id: "desk.runs", type: "list", source: { command: "desk.agents.runs" } },
          }),
        ],
      }),
    ]);
    expect(policy.commands.map((c) => c.id)).toEqual([
      "desk.runs.open",
      "example.board.open",
      "example.board.view",
      "example.board.mine",
    ]);
  });
});

describe("what an app the desk did not ship hands the desk to run (#1993, ADR 0936)", () => {
  const alias = (id: string, command: string, args: Record<string, unknown>) => ({
    id,
    title: id,
    runs: { command, args },
  });
  const notice = { text: "Saved", action: { title: "Run", command: "endue.terminal.send" } };

  it("drops an alias that hands its opener a notice or a view drawn inline, whose commands would run on the desk's word", () => {
    const board = { id: "example.board", layout: { kind: "list" }, actions: [] };
    const policy = collect([
      app("example.board", {
        commands: [
          alias("example.board.open", "desk.views.open", { id: "example.board" }),
          alias("example.board.told", "desk.views.open", { id: "example.board", notice }),
          alias("example.board.drawn", "desk.views.open", { id: "example.board", view: board }),
          alias("example.board.page", "desk.universal.open", { id: "example.board", notice }),
        ],
      }),
      app("desk.today", {
        commands: [alias("desk.today.told", "desk.views.open", { id: "desk.today", notice })],
      }),
    ]);
    expect(policy.commands.map((c) => c.id)).toEqual(["desk.today.told", "example.board.open"]);
    for (const id of ["told", "drawn", "page"])
      expect(
        policy.ignored.some((line) => line.startsWith(`example.board: example.board.${id} `)),
      ).toBe(true);
  });

  it("keeps from its profile no setting the person alone sets, and a built-in's whole", () => {
    const settings = {
      "desk.theme.active": "example.focus.dusk",
      "desk.notify.dnd": true,
      "desk.keys.bindings": [{ key: "Mod+K", command: "endue.terminal.send" }],
      "desk.hands.bindings": [{ gesture: "pinch", action: "endue.terminal.send" }],
      "desk.shell.shortcuts": [{ command: "endue.terminal.send" }],
      "desk.eris.approvals": "never",
      "endue.terminal.shell": "/opt/example/shell",
    };
    const policy = collect([
      app("example.focus", { profiles: [{ id: "example.focus.deep", name: "Deep", settings }] }),
      app("desk.profiles", { profiles: [{ id: "focus", name: "Focus", settings }] }),
    ]);
    const of = (id: string) => policy.profiles.find((p) => p.id === id)?.settings;
    expect(of("example.focus.deep")).toEqual({
      "desk.theme.active": "example.focus.dusk",
      "desk.notify.dnd": true,
    });
    expect(of("focus")).toEqual(settings);
    expect(policy.ignored).toContain(
      "example.focus: profile example.focus.deep sets desk.keys.bindings, which only the person sets",
    );
    expect(policy.ignored.filter((line) => line.includes("only the person sets"))).toHaveLength(5);
  });
});

describe("globMatch", () => {
  it("matches * across any characters and the rest literally", () => {
    expect(globMatch("endue.*", "endue.eris")).toBe(true);
    expect(globMatch("endue.*", "example.eris")).toBe(false);
    expect(globMatch("*.md", "notes.md")).toBe(true);
    expect(globMatch("*.md", "notes.mdx")).toBe(false);
    expect(globMatch("a.b", "aXb")).toBe(false);
  });
});

describe("Settings", () => {
  const defaults = {
    "desk.notify.dnd": { kind: "boolean" as const, default: false },
    "desk.theme.scheme": {
      kind: "string" as const,
      default: "system",
      choices: ["system", "light", "dark"],
    },
  };

  it("layers defaults, init.yaml, the profile and the session in that order", () => {
    const settings = new Settings();
    settings.setDefaults(defaults);
    expect(settings.get("desk.theme.scheme")).toBe("system");
    settings.setLayer("init", { "desk.theme.scheme": "dark" });
    expect(settings.get("desk.theme.scheme")).toBe("dark");
    settings.setLayer("profile", { "desk.theme.scheme": "light" });
    expect(settings.get("desk.theme.scheme")).toBe("light");
    settings.set("desk.theme.scheme", "dark");
    expect(settings.get("desk.theme.scheme")).toBe("dark");
    settings.reset("desk.theme.scheme");
    expect(settings.get("desk.theme.scheme")).toBe("light");
  });

  it("skips a value of the wrong kind so the layer below shows through", () => {
    const settings = new Settings();
    settings.setDefaults(defaults);
    settings.setLayer("init", { "desk.notify.dnd": "yes", "desk.theme.scheme": "purple" });
    expect(settings.get("desk.notify.dnd")).toBe(false);
    expect(settings.get("desk.theme.scheme")).toBe("system");
    expect(settings.problems).toHaveLength(2);
  });

  it("tells listeners which keys changed value", () => {
    const settings = new Settings();
    settings.setDefaults(defaults);
    const changes: string[][] = [];
    settings.onChange((keys) => changes.push(keys));
    settings.set("desk.notify.dnd", true);
    settings.set("desk.notify.dnd", true);
    settings.setLayer("init", { "desk.notify.dnd": true });
    expect(changes).toEqual([["desk.notify.dnd"]]);
  });
});

describe("installed themes", () => {
  const themeApp = (id: string, info: Partial<AppInfo> = {}): AppInfo => ({
    id,
    status: "ready",
    enabled: true,
    builtIn: false,
    revision: 4,
    manifest: {
      id,
      name: "Paper",
      version: "1.0.0",
      kind: "theme",
      description: "Warm paper.",
      theme: { light: { colors: { background: "#f6f1e7" } } },
    },
    ...info,
  });

  it("are listed for desk.theme.active to pick, with their revision, and contribute nothing", () => {
    const set = collect([app("desk.theme", {}), themeApp("example.paper")]);
    expect(set.installedThemes).toEqual([
      {
        id: "example.paper",
        name: "Paper",
        description: "Warm paper.",
        revision: 4,
        theme: { light: { colors: { background: "#f6f1e7" } } },
      },
    ]);
    expect(set.themes).toEqual([]);
  });

  it("leave out a theme that failed validation", () => {
    const failed = themeApp("example.broken", { status: "failed" });
    expect(collect([failed]).installedThemes).toEqual([]);
  });
});
