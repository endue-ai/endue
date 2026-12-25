// What the launcher lists and in which order (ui/model.js).
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { AppInfo } from "../../../packages/bridge/src/index";
import {
  DAILY,
  KEPT,
  matching,
  moved,
  opened,
  PAIRS,
  parts,
  placeOf,
  RECENT,
  recent,
  TYPED,
  tiles,
  unlisted,
} from "../ui/model.js";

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

/** Every built-in app, as app.list says it, from the manifests under `apps/`. */
function builtIns(): AppInfo[] {
  const folder = join(import.meta.dirname, "../..");
  return readdirSync(folder)
    .map((dir) => join(folder, dir, "app.json"))
    .filter((path) => existsSync(path))
    .map((path) => JSON.parse(readFileSync(path, "utf8")))
    .map((manifest) => ui(manifest.id, manifest.name, undefined, { manifest }));
}

describe("the launcher's tiles", () => {
  const all = tiles(apps);

  it("go by their window's name in the desk's language, and are found by the written one too", () => {
    const named = tiles(apps, undefined, "ko", { "endue.notes": "메모", "endue.git": " " });
    const notes = named.find((t) => t.id === "endue.notes");
    expect(notes).toMatchObject({ name: "메모", alias: "Notes" });
    // A blank name is none: the app keeps its own.
    expect(named.find((t) => t.id === "endue.git")).toMatchObject({ name: "Git" });
    expect(named.find((t) => t.id === "endue.git")?.alias).toBeUndefined();
    expect(matching(named, "notes").map((t) => t.id)).toEqual(["endue.notes"]);
    expect(matching(named, "메").map((t) => t.id)).toEqual(["endue.notes"]);
  });

  it("stand in two parts, every day first, and an app something else opens has no tile", () => {
    const more = [
      ...apps,
      ui("endue.sheets", "Sheets", "center"),
      ui("endue.system", "System", "center"),
      ui("endue.docker", "Docker", "center"),
      ui("example.weather", "Weather", "center", { builtIn: false }),
    ];
    const shown = parts(tiles(more));
    expect(shown.map((p) => p.kind)).toEqual(["daily", "other"]);
    expect(shown.map((p) => p.tiles.map((t) => t.name))).toEqual([
      ["Browser", "Git", "Notes", "Terminal"],
      ["Docker", "Eris", "Weather"],
    ]);
    expect(placeOf("endue.sheets")).toBe("typed");
    expect(placeOf("endue.system")).toBe("typed");
    // An app neither list names still shows: one of the desk's own, or a community app.
    expect(placeOf("endue.docker")).toBe("other");
    expect(placeOf("example.weather")).toBe("other");
  });

  it("are found by what is typed, the ones without a tile too", () => {
    const more = tiles([...apps, ui("endue.sheets", "Sheets", "center")]);
    expect(parts(more).flatMap((p) => p.tiles.map((t) => t.id))).not.toContain("endue.sheets");
    expect(matching(more, "she").map((t) => t.id)).toEqual(["endue.sheets"]);
    expect(matching(more, "endue.sh").map((t) => t.id)).toEqual(["endue.sheets"]);
  });

  it("count the apps that have no tile", () => {
    expect(unlisted(all)).toBe(0);
    const more = [...apps, ui("endue.sheets", "Sheets", "center"), ui("endue.usage", "Usage")];
    expect(unlisted(tiles(more))).toBe(2);
  });

  it("name only apps that are built in and open on the desk", () => {
    const onDesk = tiles(builtIns()).map((t) => t.id);
    for (const id of [...DAILY, ...TYPED]) expect(onDesk, id).toContain(id);
    // No app is in both lists, and none twice in one.
    expect(new Set([...DAILY, ...TYPED]).size).toBe(DAILY.length + TYPED.length);
  });

  it("are the apps that open on the desk, by name, without the desk's chrome or itself", () => {
    expect(all.map((t) => t.name)).toEqual(["Browser", "Eris", "Git", "Notes", "Terminal"]);
    expect(all.find((t) => t.id === "endue.browser")).toMatchObject({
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
    expect(second).toMatchObject({ name: "Words" });
    expect(second && "icon" in second).toBe(false);
  });

  it("sort in the desk's language", () => {
    const named = (id: string, name: string) => ui(id, name, "center");
    const swedish = tiles([named("a.z", "Zebra"), named("a.o", "Ödla")], "x", "sv");
    expect(swedish.map((t) => t.name)).toEqual(["Zebra", "Ödla"]);
    const german = tiles([named("a.z", "Zebra"), named("a.o", "Ödla")], "x", "de");
    expect(german.map((t) => t.name)).toEqual(["Ödla", "Zebra"]);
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

describe("a pair of look-alike apps (ADR 0842)", () => {
  const ids = (part: { tiles: { id: string }[] } | undefined) => part?.tiles.map((t) => t.id) ?? [];
  const partOf = (all: ReturnType<typeof tiles>, kind: string) =>
    parts(all).find((p) => p.kind === kind);
  const shown = (all: ReturnType<typeof tiles>) => parts(all).flatMap((p) => ids(p));
  const without = (gone: string, more: Partial<AppInfo> | undefined = undefined) =>
    builtIns().flatMap((app) => (app.id !== gone ? [app] : more ? [{ ...app, ...more }] : []));

  it("stand as one tile for a pair, the studio or the home first", () => {
    const all = tiles(builtIns());
    const daily = ids(partOf(all, "daily"));
    expect(daily).toContain("endue.git-studio");
    expect(daily).toContain("endue.agents");
    expect(ids(partOf(all, "other"))).toContain("endue.docker-studio");
    for (const hidden of ["endue.git", "endue.docker", "endue.local-agents"]) {
      expect(shown(all), hidden).not.toContain(hidden);
    }
    expect(daily).toHaveLength(9);
    // A pair whose tile is turned off still stands as one: opening it turns it on.
    const off = tiles(without("endue.git-studio", { enabled: false }));
    expect(shown(off)).toContain("endue.git-studio");
    expect(shown(off)).not.toContain("endue.git");
  });

  it("give the second of a pair its tile back when its pair cannot open", () => {
    expect(ids(partOf(tiles(without("endue.git-studio")), "daily"))).toContain("endue.git");
    const failed = tiles(
      without("endue.docker-studio", { status: "failed", error: "entry is missing" }),
    );
    const other = partOf(failed, "other")?.tiles ?? [];
    expect(other.find((t) => t.id === "endue.docker")).toMatchObject({ available: true });
    expect(other.find((t) => t.id === "endue.docker-studio")).toMatchObject({ available: false });
    // A pair that opens at the desk's edge has no tile, so the second has one.
    const edge = builtIns().map((app) =>
      app.id === "endue.agents" && app.manifest
        ? { ...app, manifest: { ...app.manifest, surfaces: [{ id: "main", placement: "left" }] } }
        : app,
    );
    expect(ids(partOf(tiles(edge as AppInfo[]), "daily"))).toContain("endue.local-agents");
  });

  it("find both apps of a pair by what is typed", () => {
    const all = tiles(builtIns());
    const found = (typed: string) => matching(all, typed).map((t) => t.id);
    expect(found("git")).toEqual(expect.arrayContaining(["endue.git", "endue.git-studio"]));
    expect(found("git studio")[0]).toBe("endue.git-studio");
    expect(found("local agents")).toContain("endue.local-agents");
  });

  it("count the hidden half of a pair among the apps without a tile", () => {
    const pair = [
      ui("endue.git", "Git", "center"),
      ui("endue.git-studio", "Git Studio", "center"),
      ui("endue.docker", "Docker", "center"),
      ui("endue.docker-studio", "Docker Studio", "center"),
      ui("endue.agents", "Agents", "center"),
      ui("endue.local-agents", "Local agents", "center"),
    ];
    expect(unlisted(tiles(pair))).toBe(3);
    // Without its pair, Git has a tile and is not counted.
    expect(unlisted(tiles(pair.filter((app) => app.id !== "endue.git-studio")))).toBe(2);
  });

  it("name pairs of built-in apps that open on the desk", () => {
    const onDesk = tiles(builtIns()).map((t) => t.id);
    const named = Object.entries(PAIRS).flat();
    expect(named.length).toBeGreaterThan(0);
    for (const id of named) expect(onDesk, id).toContain(id);
    // No app is in two pairs, and none stands for itself.
    expect(new Set(named).size).toBe(named.length);
    for (const id of named) expect(TYPED, id).not.toContain(id);
  });
});
