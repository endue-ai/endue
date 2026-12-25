import { type AppInfo, BridgeClient, browserStub } from "@endue-ai/bridge";
import { describe, expect, it } from "vitest";
import designManifest from "../../../../apps/design/app.json";
import softManifest from "../../../../apps/design-soft/app.json";
import themeManifest from "../../../../apps/theme/app.json";
import amberManifest from "../../../../apps/theme-amber/app.json";
import pebbleManifest from "../../../../apps/theme-pebble/app.json";
import { themeHandlers } from "../bridge/core-themes";
import type { Clock } from "../clock";
import { PolicyHub } from "../hub";
import type { DeskContext } from "./context";
import { installTheme } from "./theme";

// #1990, ADR 0935: a look removed while it is in force, whichever screen or Eris removed it, puts
// the endue one back in force; the desk does not keep naming a look it no longer has.

const app = (manifest: unknown): AppInfo =>
  ({
    id: (manifest as { id: string }).id,
    status: "ready",
    enabled: true,
    builtIn: false,
    revision: 1,
    manifest,
  }) as AppInfo;

const AMBER = "endue.theme-amber";
const PEBBLE = "endue.theme-pebble";
const SOFT = "endue.design-soft";

function setup() {
  const apps = [themeManifest, designManifest, amberManifest, pebbleManifest, softManifest].map(
    app,
  );
  const handlers = themeHandlers(apps, () => {});
  const bridge = new BridgeClient(browserStub(handlers));
  const hub = new PolicyHub(bridge);
  hub.apply(apps);
  const root = {
    dataset: {},
    ownerDocument: { fonts: undefined, defaultView: null },
    style: { length: 0, item: () => "", setProperty: () => {}, removeProperty: () => {} },
  } as unknown as HTMLElement;
  const ctx = {
    hub,
    root,
    win: {} as Window,
    clock: {} as Clock,
    bridge,
    share: () => {},
  } as unknown as DeskContext;
  const theme = installTheme(ctx, root);
  const without = (id: string) => hub.apply(apps.filter((a) => a.id !== id));
  return { theme, hub, apps, without };
}

describe("a look removed while it is in force", () => {
  it("puts the endue theme back in force when the theme in force goes", () => {
    const { theme, hub, without } = setup();
    hub.settings.set("desk.theme.active", AMBER);
    expect(theme.state().active).toBe(AMBER);
    without(AMBER);
    expect(hub.settings.get("desk.theme.active", "x")).toBe("");
    expect(theme.state().active).toBeUndefined();
  });

  it("puts the endue design system back in force when the one in force goes", () => {
    const { theme, hub, without } = setup();
    hub.settings.set("desk.design.active", SOFT);
    expect(theme.designs.active()).toBe(SOFT);
    without(SOFT);
    expect(hub.settings.get("desk.design.active", "x")).toBe("");
    expect(theme.designs.active()).toBe("");
  });

  it("changes nothing when a look not in force goes", () => {
    const { hub, without } = setup();
    hub.settings.set("desk.theme.active", AMBER);
    hub.settings.set("desk.design.active", SOFT);
    without(PEBBLE);
    expect(hub.settings.get("desk.theme.active", "")).toBe(AMBER);
    expect(hub.settings.get("desk.design.active", "")).toBe(SOFT);
  });

  it("keeps a look named before the apps are read, and one that comes back with them", () => {
    const { theme, hub, apps } = setup();
    hub.apply([]);
    hub.settings.set("desk.theme.active", AMBER);
    hub.settings.set("desk.design.active", SOFT);
    hub.apply(apps);
    expect(hub.settings.get("desk.theme.active", "")).toBe(AMBER);
    expect(hub.settings.get("desk.design.active", "")).toBe(SOFT);
    expect(theme.state().active).toBe(AMBER);
  });
});
