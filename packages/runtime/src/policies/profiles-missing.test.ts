/**
 * Acceptance tests of #1944: a profile that turns on apps the desk does not have says so once, on a
 * switch, naming them, with an Install action for each official one (desk.apps.install-official,
 * which installs only on the person's press). Nothing is installed by the switch itself, and the
 * quiet apply at start posts nothing.
 */
import type { AppManifest, ProfileContribution } from "@endue-ai/bridge";
import { describe, expect, it } from "vitest";
import { browserCore, memoryStore } from "../bridge/core";
import { PolicyHub } from "../hub";
import type { NoticeInput } from "../notify";
import { INSTALL_OFFICIAL } from "../official/needed";
import type { DeskContext } from "./context";
import { installProfiles } from "./profiles";

const NOTES = "example.notes";
/** In the build's official catalog, and not installed here. */
const PROJECTS = "endue.projects";
const MANAGE = { permission: "app:manage" } as const;

const PROFILES: ProfileContribution[] = [
  { id: "plain", name: "Plain" },
  { id: "builder", name: "Builder morning", apps: { enabled: [NOTES, PROJECTS, "acme.gone"] } },
  { id: "notes", name: "Notes only", apps: { enabled: [NOTES] } },
];

const ui = (id: string): AppManifest => ({
  id,
  version: "0.1.0",
  kind: "ui",
  entry: "ui/index.html",
  surfaces: [{ id: "main", title: id, placement: "center" }],
});

async function desk(start = "plain") {
  const core = browserCore({
    manifests: [
      {
        id: "desk.profiles",
        version: "0.1.0",
        kind: "policy",
        contributes: { profiles: PROFILES },
      },
      ui(NOTES),
    ],
    off: [NOTES],
    store: memoryStore({}),
    init: { profile: start },
  });
  const bridge = core.client;
  const hub = new PolicyHub(bridge);
  const list = async () => hub.apply((await bridge.call("app.list", { scope: MANAGE })).apps);
  await list();
  await hub.readInit(bridge);
  const notices: NoticeInput[] = [];
  const profiles = installProfiles(
    { hub, bridge, language: () => "en" } as unknown as DeskContext,
    (n) => notices.push(n),
  );
  await hub.commands.settled();
  await profiles.start();
  const missing = () => notices.filter((n) => n.level === "warning");
  const switchTo = async (id: string) => {
    await list();
    await hub.commands.run("desk.profiles.switch", { id });
  };
  const ids = () => core.apps.map((p) => p.id);
  return { core, notices, missing, switchTo, ids };
}

describe("a profile whose apps are not all installed", () => {
  it("names the missing apps once and offers the official one's install", async () => {
    const d = await desk();
    await d.switchTo("builder");
    expect(d.missing()).toHaveLength(1);
    const [notice] = d.missing();
    expect(notice?.title).toContain("Builder morning");
    expect(notice?.body).toContain("Projects");
    expect(notice?.body).toContain("acme.gone");
    expect(notice?.actions).toEqual([
      { label: "Install Projects", command: INSTALL_OFFICIAL, args: { app: PROJECTS } },
    ]);
    // The switch turned on what it has and installed nothing.
    expect(d.core.apps.find((p) => p.id === NOTES)?.enabled).toBe(true);
    expect(d.ids()).not.toContain(PROJECTS);
  });

  it("posts nothing when every app the profile turns on is installed", async () => {
    const d = await desk();
    await d.switchTo("notes");
    expect(d.missing()).toEqual([]);
  });

  it("posts nothing at the quiet apply of a start", async () => {
    const d = await desk("builder");
    expect(d.missing()).toEqual([]);
  });
});
