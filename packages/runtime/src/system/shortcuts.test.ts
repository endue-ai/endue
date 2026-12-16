// The shortcut bar's list and what its "+" offers (ADR 0274): plain data, no DOM.
import type { AppInfo } from "@endue-ai/bridge";
import { describe, expect, it } from "vitest";
import type { CommandInfo } from "../commands";
import { appIconsFrom } from "../shell/app-icons";
import {
  added,
  choices,
  DEFAULT_SHORTCUTS,
  iconOf,
  type Known,
  keyOf,
  labelOf,
  MAX,
  matching,
  moved,
  removed,
  type Shortcut,
  shortcutOf,
  shortcutsOf,
} from "./shortcuts";

const app = (id: string, name: string, placement?: string, over: Partial<AppInfo> = {}): AppInfo =>
  ({
    id,
    status: "ready",
    enabled: true,
    builtIn: true,
    revision: 1,
    manifest: {
      id,
      name,
      version: "0.1.0",
      kind: "ui",
      surfaces: placement ? [{ id: "main", title: name, placement }] : [],
    },
    ...over,
  }) as AppInfo;

const command = (id: string, title: string, keywords: string[] = []): CommandInfo => ({
  id,
  title,
  keywords,
  provider: "desk",
});

const known = (over: Partial<Known> = {}): Known => ({
  apps: [
    app("endue.terminal", "Terminal", "center"),
    app("endue.notes", "Notes", "floating"),
    app("endue.files", "Files"),
    app("endue.toolbar", "Status", "right"),
    app("endue.launcher", "Launcher", "overlay"),
    app("endue.broken", "Broken", "center", { status: "failed", error: "no entry" }),
    {
      ...app("endue.today", "Today"),
      manifest: { ...app("x", "Today").manifest, kind: "view" },
    } as AppInfo,
  ],
  commands: [
    command("desk.palette.open", "Search Desk and this computer", ["search"]),
    command("endue.launcher.open", "Launcher: Show all apps"),
    command("desk.settings.open", "Settings"),
    command("desk.windows.tile", "Tile windows", ["arrange"]),
    command("desk.shortcuts.add", "Add a shortcut"),
  ],
  named: (id) => ({ "desk.palette.open": "Search", "endue.launcher.open": "All apps" })[id],
  ...over,
});

describe("the shortcut list (desk.shell.shortcuts)", () => {
  it("reads an app or a command each once, in order, at most twelve", () => {
    const many = Array.from({ length: 20 }, (_, i) => ({ app: `p.n${i}` }));
    expect(shortcutsOf(many)).toHaveLength(MAX);
    expect(
      shortcutsOf([
        { command: "desk.palette.open" },
        { app: "endue.notes" },
        { app: "endue.notes" },
        { app: "endue.notes", command: "desk.palette.open" },
        { app: "has space" },
        { command: "desk.shortcuts.add" },
        "endue.notes",
        null,
        { app: "endue.files", extra: true },
      ]),
    ).toEqual([{ command: "desk.palette.open" }, { app: "endue.notes" }, { app: "endue.files" }]);
  });

  it("a value that is no list is Search alone; an empty list is an empty bar", () => {
    expect(shortcutsOf(undefined)).toEqual(DEFAULT_SHORTCUTS);
    expect(shortcutsOf("desk.palette.open")).toEqual(DEFAULT_SHORTCUTS);
    expect(shortcutsOf([])).toEqual([]);
    expect(shortcutOf({ command: "desk.shortcuts.remove" })).toBeUndefined();
  });

  it("adds at the end once, never past twelve, removes and moves within the list", () => {
    const notes: Shortcut = { app: "endue.notes" };
    const search: Shortcut = { command: "desk.palette.open" };
    const files: Shortcut = { app: "endue.files" };
    expect(added([search], notes)).toEqual([search, notes]);
    expect(added([search, notes], notes)).toEqual([search, notes]);
    const full = Array.from({ length: MAX }, (_, i) => ({ app: `p.n${i}` }));
    expect(added(full, notes)).toEqual(full);
    expect(removed([search, notes], search)).toEqual([notes]);
    expect(moved([search, notes, files], files, -1)).toEqual([search, files, notes]);
    expect(moved([search, notes, files], search, -1)).toEqual([search, notes, files]);
    expect(moved([search, notes, files], search, 1)).toEqual([notes, search, files]);
    expect(keyOf(notes)).toBe("app:endue.notes");
    expect(keyOf(search)).toBe("command:desk.palette.open");
  });

  it("shows a desk action's icon and the one an app names; other shortcuts a letter", () => {
    const named = (id: string, icon: string) => ({ id, manifest: { id, icon } }) as AppInfo;
    appIconsFrom(() => [named("endue.terminal", "terminal"), named("endue.notes", "note")]);
    expect(iconOf({ command: "desk.palette.open" })).toBe("search");
    expect(iconOf({ command: "endue.launcher.open" })).toBe("grid");
    expect(iconOf({ app: "endue.terminal" })).toBe("terminal");
    expect(iconOf({ app: "endue.notes" })).toBe("note");
    expect(iconOf({ app: "someone.weather" })).toBeUndefined();
    expect(iconOf({ command: "desk.windows.tile" })).toBeUndefined();
    appIconsFrom(() => []);
  });
});

describe("what the + offers", () => {
  it("the desk's actions it knows, then the apps that open on the desk, then other commands", () => {
    const all = choices(known());
    expect(all.map((c) => [c.group, c.name])).toEqual([
      ["desk", "Search"],
      ["desk", "All apps"],
      ["desk", "Settings"],
      ["apps", "Files"],
      ["apps", "Notes"],
      ["apps", "Terminal"],
      ["commands", "Tile windows"],
    ]);
  });

  it("with nothing typed: the actions, the apps, and only the commands already on the bar", () => {
    const all = choices(known());
    const names = (on: Shortcut[]) => matching(all, "", on).map((c) => c.name);
    expect(names([])).not.toContain("Tile windows");
    expect(names([{ command: "desk.windows.tile" }])).toContain("Tile windows");
  });

  it("typed: names that start with it, a word of the name, the id or keywords, then the inside", () => {
    const all = choices(known());
    const found = (typed: string) => matching(all, typed, []).map((c) => c.name);
    // "te" inside Notes, or inside Search's "…this computer", finds neither: too short.
    expect(found("te")).toEqual(["Terminal"]);
    expect(found("ote")).toEqual(["Notes"]);
    // All apps by its command's own title, "Launcher: Show all apps".
    expect(found("s")).toEqual(["Search", "Settings", "All apps"]);
    expect(found("w")).toEqual(["Tile windows"]);
    expect(found("ap")).toEqual(["All apps"]);
    // The title's words and the keywords find what the bar names otherwise.
    expect(found("computer")).toEqual(["Search"]);
    expect(found("arrange")).toEqual(["Tile windows"]);
    expect(found("endue.files")).toEqual(["Files"]);
    expect(found("files")).toEqual(["Files"]);
    // An id's owner finds nothing: every one of these ids starts with "endue" (or "desk").
    expect(found("endue")).toEqual([]);
    expect(found("desk.windows")).toEqual(["Tile windows"]);
    expect(found("zzz")).toEqual([]);
  });

  it("finds Korean names by a word's start", () => {
    const all = choices(
      known({
        named: (id) => ({ "desk.palette.open": "검색", "endue.launcher.open": "모든 앱" })[id],
      }),
    );
    const found = (typed: string) => matching(all, typed, []).map((c) => c.name);
    expect(found("검")).toEqual(["검색"]);
    expect(found("앱")).toEqual(["모든 앱"]);
  });

  it("names a shortcut, and says when its app or command is gone once they are listed", () => {
    expect(labelOf({ app: "endue.notes" }, known())).toEqual({ name: "Notes", missing: false });
    expect(labelOf({ app: "endue.broken" }, known())).toEqual({ name: "Broken", missing: true });
    expect(labelOf({ app: "endue.gone" }, known())).toEqual({
      name: "endue.gone",
      missing: true,
    });
    expect(labelOf({ command: "desk.palette.open" }, known())).toEqual({
      name: "Search",
      missing: false,
    });
    expect(labelOf({ command: "endue.gone.open" }, known()).missing).toBe(true);
    // Before the first lists, nothing is missing.
    const early = known({ apps: [], commands: [] });
    expect(labelOf({ app: "endue.notes" }, early)).toEqual({
      name: "endue.notes",
      missing: false,
    });
    expect(labelOf({ command: "desk.palette.open" }, early)).toEqual({
      name: "Search",
      missing: false,
    });
  });
});
