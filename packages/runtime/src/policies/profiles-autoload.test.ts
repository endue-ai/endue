import type { AppManifest, ProfileContribution } from "@endue-ai/bridge";
import { describe, expect, it } from "vitest";
import { browserCore, memoryStore } from "../bridge/core";
import { checkProfileFile, readDeskYaml } from "../desk-yaml";
import { PolicyHub } from "../hub";
import type { DeskContext } from "./context";
import { installProfiles, OFF_KEY } from "./profiles";

const SHEETS = "example.sheets";
const NOTES = "example.notes";
const MANAGE = { permission: "app:manage" } as const;

const ASKER = "example.asker";
const PROFILES: ProfileContribution[] = [
  { id: "plain", name: "Plain" },
  { id: "all", name: "All", apps: { enabled: [SHEETS, NOTES] } },
  { id: "quiet", name: "Quiet", apps: { disabled: [SHEETS, NOTES] } },
  { id: "silent", name: "Silent", apps: { disabled: [NOTES, ASKER] } },
];

const ui = (id: string, autoload = false): AppManifest => ({
  id,
  version: "0.1.0",
  kind: "ui",
  entry: "ui/index.html",
  surfaces: [{ id: "main", title: id, placement: "center" }],
  ...(autoload ? { autoload: true } : {}),
});

/**
 * desk.profiles on the stub core, an autoload app (off at start) and a plain one; `off` off at
 * start too, `on` on (desk.files turned it on for a file, say), `missing` not installed and
 * answered as missing by app.list (ADR 0963).
 */
async function desk(
  off: string[],
  store: Record<string, unknown> = {},
  on: string[] = [],
  missing: string[] = [],
) {
  const manifests: AppManifest[] = [
    {
      id: "desk.profiles",
      version: "0.1.0",
      kind: "policy",
      contributes: { profiles: PROFILES },
    },
    ui(SHEETS, true),
    ui(NOTES),
    // The app that asks the person (perm:manage), as endue.permissions is.
    { ...ui(ASKER), permissions: [{ permission: "perm:manage" }] },
  ];
  const core = browserCore({
    manifests: manifests.filter(({ id }) => !missing.includes(id)),
    off,
    store: memoryStore(store),
    init: { profile: "plain" },
  });
  for (const info of core.apps) if (on.includes(info.id)) info.enabled = true;
  const bridge = core.client;
  const hub = new PolicyHub(bridge);
  const since = "2027-01-01T00:00:00Z";
  const list = async () =>
    hub.apply(
      (await bridge.call("app.list", { scope: MANAGE })).apps,
      missing.map((id) => ({ id, since })),
    );
  await list();
  await hub.readInit(bridge);
  const profiles = installProfiles({ hub, bridge } as unknown as DeskContext, () => {});
  await hub.commands.settled();
  await profiles.start();
  const enabled = (id: string) => core.apps.find((p) => p.id === id)?.enabled;
  const switchTo = async (id: string) => {
    await list();
    await hub.commands.run("desk.profiles.switch", { id });
  };
  return { core, hub, store, enabled, switchTo };
}

describe("desk.profiles leaves autoload apps as they are", () => {
  it("switching to a profile that disables nothing leaves an off autoload app off", async () => {
    // An earlier switch turned both off (before the app was autoload, say).
    const d = await desk([SHEETS, NOTES], { [OFF_KEY]: [SHEETS, NOTES] });
    await d.switchTo("plain");
    expect(d.enabled(SHEETS)).toBe(false);
    expect(d.enabled(NOTES)).toBe(true);
    expect(d.store[OFF_KEY]).toEqual([]);
  });

  it("a profile that names an autoload app among its enabled ones leaves it off", async () => {
    const d = await desk([SHEETS, NOTES]);
    await d.switchTo("all");
    expect(d.enabled(SHEETS)).toBe(false);
    expect(d.enabled(NOTES)).toBe(true);
  });

  it("a profile that disables an autoload app that is on leaves it on", async () => {
    const d = await desk([], {}, [SHEETS]);
    expect(d.enabled(SHEETS)).toBe(true);
    await d.switchTo("quiet");
    expect(d.enabled(SHEETS)).toBe(true);
    expect(d.enabled(NOTES)).toBe(false);
    expect(d.store[OFF_KEY]).toEqual([NOTES]);
  });

  it("a saved profile does not list autoload apps", async () => {
    const d = await desk([SHEETS]);
    await d.hub.commands.run("desk.profiles.save", { id: "mine", name: "Mine" });
    const read = readDeskYaml(
      "mine",
      d.core.folder.read("~/.desk/profiles/mine.yaml") ?? "",
      checkProfileFile,
    );
    expect(read.ok && read.value.apps).toEqual({
      enabled: ["desk.profiles", NOTES, ASKER],
      disabled: [],
    });
  });

  it("never turns off the app that asks the person", async () => {
    const d = await desk([SHEETS]);
    expect(d.enabled(ASKER)).toBe(true);
    await d.switchTo("silent");
    expect(d.enabled(NOTES)).toBe(false);
    expect(d.enabled(ASKER)).toBe(true);
  });
});

describe("desk.profiles keeps the place of an app missing at a start (ADR 0963)", () => {
  it("one a switch turned off stays on the list while missing, and comes back on as it returns", async () => {
    const first = await desk([], { [OFF_KEY]: [NOTES] }, [], [NOTES]);
    expect(first.store[OFF_KEY]).toEqual([NOTES]);
    await first.switchTo("all");
    expect(first.store[OFF_KEY]).toEqual([NOTES]);
    // The next start has it again, off as the switch left it: a profile that leaves it on.
    const back = await desk([NOTES], first.store);
    expect(back.enabled(NOTES)).toBe(true);
    expect(back.store[OFF_KEY]).toEqual([]);
  });

  it("one app.list names no more, gone for good, leaves the list", async () => {
    const d = await desk([], { [OFF_KEY]: [NOTES] }, [], [NOTES]);
    expect(d.store[OFF_KEY]).toEqual([NOTES]);
    // Missing for 90 days, or removed by the person: neither installed nor missing.
    d.hub.apply(d.hub.apps, []);
    await d.hub.commands.run("desk.profiles.switch", { id: "all" });
    expect(d.store[OFF_KEY]).toEqual([]);
  });
});
