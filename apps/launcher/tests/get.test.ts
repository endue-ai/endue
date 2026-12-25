// The launcher's third part, "Get more apps" (ui/get.js): made only from desk.apps.official's
// answer, the build's own catalog; groups first, then the official apps in no group with a tile,
// then Browse; and what is typed finds an official app that is not installed.
import { describe, expect, it } from "vitest";
import type { AppInfo } from "../../../packages/bridge/src/index";
import { BROWSE, getPart, officialOf, searched, toGet } from "../ui/get.js";
import { parts, tiles, unlisted } from "../ui/model.js";

const ui = (id: string, name: string) =>
  ({
    id,
    status: "ready",
    enabled: true,
    builtIn: true,
    revision: 1,
    manifest: { id, name, version: "0.1.0", kind: "ui", entry: "ui/index.html" },
  }) as AppInfo;

const DEV = [
  "endue.docker",
  "endue.docker-studio",
  "endue.database",
  "endue.api-studio",
  "endue.ports",
];
const official = (installed: string[]) => ({
  apps: [
    { id: "endue.docker", name: "Docker", icon: "layers", groups: ["dev-tools"] },
    { id: "endue.docker-studio", name: "Docker Studio", icon: "layers", groups: ["dev-tools"] },
    { id: "endue.database", name: "Database", icon: "database", groups: ["dev-tools"] },
    { id: "endue.api-studio", name: "API Studio", icon: "braces", groups: ["dev-tools"] },
    { id: "endue.ports", name: "Ports", icon: "target", groups: ["dev-tools"] },
    { id: "endue.astronomy", name: "Solar system", icon: "moon", groups: [] },
    { id: "endue.projects", name: "Projects", icon: null, groups: [] },
  ].map((app) => ({ ...app, installed: installed.includes(app.id) })),
  groups: [{ id: "dev-tools", name: "Developer tools", apps: DEV }],
});
/** The desk's apps: the official ones installed, and any others. */
const desk = (installed: string[], others: AppInfo[] = []) =>
  tiles([...installed.map((id) => ui(id, id.slice(6))), ...others]);

describe("the launcher's Get more apps", () => {
  it("puts the groups first, then the official apps in no group that has a tile, then Browse", () => {
    const installed = ["endue.docker", "endue.docker-studio", "endue.api-studio", "endue.projects"];
    const offer = officialOf(official(installed));
    const part = getPart(offer, desk(installed), "Browse the market");
    expect(part.map((t) => t.id)).toEqual(["group:dev-tools", "endue.astronomy", BROWSE]);
    expect(part[0]).toMatchObject({ get: "group", group: "dev-tools", name: "Developer tools" });
    expect(part[0]?.count).toBe(2);
    expect(part[1]).toMatchObject({ get: "app", name: "Solar system", icon: "moon" });
    expect(part[2]).toMatchObject({ get: "browse", name: "Browse the market" });
    // Database and Ports are in the group's tile, not alone.
    expect(part.some((t) => t.id === "endue.database" || t.id === "endue.ports")).toBe(false);
  });

  it("drops a group whose apps are all installed, and then lists nothing of it", () => {
    const installed = [...DEV, "endue.projects"];
    const part = getPart(officialOf(official(installed)), desk(installed), "Browse");
    expect(part.map((t) => t.id)).toEqual(["endue.astronomy", BROWSE]);
  });

  it("never lists an installed official app as one to get", () => {
    const installed = [...DEV, "endue.astronomy", "endue.projects"];
    expect(getPart(officialOf(official(installed)), desk(installed), "Browse")).toEqual([
      expect.objectContaining({ id: BROWSE }),
    ]);
    // An app the launcher lists is installed, whatever the answer says of it.
    const said = officialOf(official([...DEV, "endue.projects"]));
    const listed = desk([...DEV, "endue.projects", "endue.astronomy"]);
    expect(toGet(said, listed).map((t) => t.id)).toEqual([]);
    expect(getPart(said, listed, "Browse").map((t) => t.id)).toEqual([BROWSE]);
  });

  it("finds an official app not installed by what is typed, after the installed matches", () => {
    const installed = ["endue.docker-studio"];
    const all = desk(installed);
    const found = searched(all, officialOf(official(installed)), "dock");
    expect(found.map((t) => t.id)).toEqual(["endue.docker-studio", "endue.docker"]);
    expect(found[0]).not.toHaveProperty("get");
    expect(found[1]).toMatchObject({ get: "app", name: "Docker" });
    // Without an answer the installed matches stand alone.
    expect(searched(all, undefined, "dock").map((t) => t.id)).toEqual(["endue.docker-studio"]);
  });

  it("makes no get tile for an app that is not in the catalog", () => {
    const named = ui("market.endue-official", "endue official Docker");
    const all = desk([], [named]);
    // In More apps as any community app.
    expect(parts(all)).toEqual([
      { kind: "other", tiles: [expect.objectContaining({ id: "market.endue-official" })] },
    ]);
    const offer = officialOf(official([]));
    const gets = [...getPart(offer, all, "Browse"), ...toGet(offer, all)];
    expect(gets.some((t) => t.id === "market.endue-official")).toBe(false);
    expect(searched(all, offer, "official").map((t) => t.id)).toEqual(["market.endue-official"]);
  });

  it("counts no get tile among the apps without a tile", () => {
    const all = desk([]);
    const offer = officialOf(official([]));
    expect(getPart(offer, all, "Browse").length).toBe(4);
    expect(unlisted(all)).toBe(0);
  });

  it("reads an answer it does not know as none, and drops what is not an official app", () => {
    for (const said of [undefined, null, "apps", { apps: "x" }, { apps: [], groups: {} }])
      expect(officialOf(said)).toBeUndefined();
    const offer = officialOf({
      apps: [
        { id: "endue.astronomy", name: "Solar system", icon: "moon", groups: [], installed: false },
        { id: "Not an id", name: "Bad", groups: [], installed: false },
        { id: "endue.ports", name: 5, groups: [], installed: false },
        { id: "endue.network", name: "Network", groups: "dev-tools", installed: false },
      ],
      groups: [{ id: "dev-tools", name: "Developer tools", apps: ["endue.ports"] }, { id: 3 }],
    });
    expect(offer?.apps.map((a) => a.id)).toEqual(["endue.astronomy"]);
    expect(offer?.groups.map((g) => g.id)).toEqual(["dev-tools"]);
    // A group with none of the apps to get has no tile; Browse stays.
    expect(getPart(offer, [], "Browse").map((t) => t.id)).toEqual(["endue.astronomy", BROWSE]);
    // No answer, an older runtime's: Browse alone.
    expect(getPart(undefined, [], "Browse").map((t) => t.id)).toEqual([BROWSE]);
  });

  it("orders the apps to get by name in the desk's language, and cuts no name", () => {
    const long = "A very long official app name that no tile can hold on one line";
    const offer = officialOf({
      apps: [
        { id: "endue.b", name: "나무", icon: null, groups: [], installed: false },
        { id: "endue.a", name: "가지", icon: null, groups: [], installed: false },
        { id: "endue.c", name: long, icon: null, groups: [], installed: false },
      ],
      groups: [],
    });
    // Korean puts Hangul before Latin.
    expect(toGet(offer, [], "ko").map((t) => t.name)).toEqual(["가지", "나무", long]);
    expect(toGet(offer, [], "ko")[0]).toMatchObject({ open: false, available: true });
  });
});
