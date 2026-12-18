// What the launcher lists and in which order (ui/model.js).
import { describe, expect, it } from "vitest";
import type { AppInfo } from "../../../packages/bridge/src/index";
import { initialsOf, KEPT, matching, moved, opened, RECENT, recent, tiles } from "../ui/model.js";

const ui = (id: string, name: string, placement?: string, more: Partial<AppInfo> = {}) =>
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
      entry: "ui/index.html",
      ...(placement ? { surfaces: [{ id: "main", placement }] } : {}),
    },
    ...more,
  }) as AppInfo;

const apps = [
  ui("endue.terminal", "Terminal", "center"),
  ui("endue.browser", "Browser", "center", { enabled: false }),
  ui("endue.eris", "Eris", "floating"),
  ui("endue.notes", "Notes"),
  ui("endue.sidebar", "Apps", "left"),
  ui("endue.toolbar", "Status", "right"),
  ui("desk.palette", "Palette", "overlay"),
  ui("endue.launcher", "Launcher", "overlay"),
  ui("endue.git", "Git", "center", { status: "failed", error: "entry is missing" }),
  {
    ...ui("desk.display", "Display"),
    manifest: { id: "desk.display", version: "0.1.0", kind: "policy" },
  } as AppInfo,
];

describe("the launcher's tiles", () => {
  const all = tiles(apps);

  it("are the apps that open on the desk, by name, without the desk's chrome or itself", () => {
    expect(all.map((t) => t.name)).toEqual(["Browser", "Eris", "Git", "Notes", "Terminal"]);
    expect(all.find((t) => t.id === "endue.browser")).toMatchObject({
      initial: "B",
      open: false,
      available: true,
    });
    expect(all.find((t) => t.id === "endue.git")).toMatchObject({
      available: false,
      reason: "entry is missing",
    });
  });

  it("leave out a temporary app (an Eris sketch) and keep the app it becomes once kept", () => {
    const sketch = ui("local.sketch-rain", "Rain", "center", { builtIn: false, temporary: true });
    expect(tiles([sketch]).map((t) => t.id)).toEqual([]);
    const kept = { ...sketch, temporary: undefined };
    expect(tiles([kept]).map((t) => t.id)).toEqual(["local.sketch-rain"]);
  });

  it("carry the icon their app names, as it is written", () => {
    const sheets = ui("example.sheets", "Sheets", "center");
    if (sheets.manifest) sheets.manifest.icon = "table";
    const [first, second] = tiles([sheets, ui("example.words", "Words", "center")]);
    expect(first).toMatchObject({ name: "Sheets", icon: "table" });
    expect(second).toMatchObject({ name: "Words", initial: "W" });
    expect(second && "icon" in second).toBe(false);
  });

  it("show two initials for a name of two words, and sort in the desk's language (SH-08)", () => {
    expect(initialsOf("Git")).toBe("G");
    expect(initialsOf("Git Studio")).toBe("GS");
    expect(initialsOf("  ")).toBe("?");
    const named = (id: string, name: string) => ui(id, name, "center");
    const swedish = tiles([named("a.z", "Zebra"), named("a.o", "Ödla")], "x", "sv");
    expect(swedish.map((t) => t.name)).toEqual(["Zebra", "Ödla"]);
    const german = tiles([named("a.z", "Zebra"), named("a.o", "Ödla")], "x", "de");
    expect(german.map((t) => t.name)).toEqual(["Ödla", "Zebra"]);
  });

  it("go by their window's title in the desk's language, found by it and by the English name (issue 1692)", () => {
    // The desk answers the launcher's app.list with each window's title in its language.
    const korean = (id: string, name: string, title: string) => {
      const info = ui(id, name, "center");
      return {
        ...info,
        manifest: { ...info.manifest, surfaces: [{ id: "main", title }] },
      } as AppInfo;
    };
    const ko = tiles(
      [korean("endue.terminal", "Terminal", "터미널"), korean("endue.notes", "Notes", "메모")],
      "endue.launcher",
      "ko",
    );
    expect(ko.map((t) => [t.name, t.english, t.initial])).toEqual([
      ["메모", "Notes", "메"],
      ["터미널", "Terminal", "터"],
    ]);
    expect(matching(ko, "터미널").map((t) => t.id)).toEqual(["endue.terminal"]);
    expect(matching(ko, "term").map((t) => t.id)).toEqual(["endue.terminal"]);
    // In English the title is the name: nothing besides it.
    expect(all.find((t) => t.id === "endue.terminal")).not.toHaveProperty("english");
  });

  it("are filtered by what is typed: names that start with it, then hold it, then ids", () => {
    expect(matching(all, "").map((t) => t.name)).toEqual(all.map((t) => t.name));
    expect(matching(all, " NO ").map((t) => t.name)).toEqual(["Notes"]);
    expect(matching(all, "er").map((t) => t.name)).toEqual(["Eris", "Browser", "Terminal"]);
    expect(matching(all, "endue.g").map((t) => t.name)).toEqual(["Git"]);
    expect(matching(all, "zzz")).toEqual([]);
  });

  it("show what was opened lately first, only what is still installed, six at most", () => {
    expect(recent(all, ["endue.notes", "gone.app", "endue.browser"]).map((t) => t.name)).toEqual([
      "Notes",
      "Browser",
    ]);
    expect(recent(all, undefined)).toEqual([]);
    expect(recent(all, "endue.notes")).toEqual([]);
    const many = Array.from({ length: 9 }, (_, i) => ui(`a.p${i}`, `P${i}`));
    expect(
      recent(
        tiles(many),
        many.map((p) => p.id),
      ),
    ).toHaveLength(RECENT);
  });

  it("remember an opened app first and once, and no more than they keep", () => {
    expect(opened(["a.b", "c.d"], "c.d")).toEqual(["c.d", "a.b"]);
    expect(opened(undefined, "a.b")).toEqual(["a.b"]);
    const full = Array.from({ length: KEPT }, (_, i) => `p.n${i}`);
    expect(opened(full, "new.one")).toHaveLength(KEPT);
    expect(opened(full, "new.one")[0]).toBe("new.one");
  });

  it("move the selection through a grid, staying where there is no tile", () => {
    // Seven tiles, three a row: 0 1 2 / 3 4 5 / 6.
    expect(moved(7, 1, "right", 3)).toBe(2);
    expect(moved(7, 0, "left", 3)).toBe(0);
    expect(moved(7, 1, "down", 3)).toBe(4);
    expect(moved(7, 4, "down", 3)).toBe(4);
    expect(moved(7, 3, "down", 3)).toBe(6);
    expect(moved(7, 6, "up", 3)).toBe(3);
    expect(moved(7, 6, "right", 3)).toBe(6);
    expect(moved(0, 0, "down", 3)).toBe(0);
  });
});
