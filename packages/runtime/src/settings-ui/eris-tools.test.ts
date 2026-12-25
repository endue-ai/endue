// @vitest-environment jsdom
// Settings › Apps' Eris's tools (#1789): the apps Eris works with and the desk's own settings
// pages, which have no tile in the launcher (#1756), each by its window's name with an Open button.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { type AppInfo, type AppManifest, LANGUAGES } from "@endue-ai/bridge";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { browserCore } from "../bridge/core";
import { Preferences } from "../core/preferences";
import { PolicyHub } from "../hub";
import { ShortcutRouter } from "../input";
import type { DeskContext } from "../policies/context";
import { installKeys } from "../policies/keys";
import { appSettings, declaredSearch } from "./declared";
import { ERIS_TOOLS, erisToolsGroup } from "./eris-tools";
import en from "./messages/en.json";
import ko from "./messages/ko.json";
import { findSections } from "./panels";
import { installSettingsWindow } from "./window";

const repo = join(import.meta.dirname, "../../../..");

beforeAll(() => {
  const proto = HTMLDialogElement.prototype;
  if (typeof proto.showModal === "function") return;
  Object.assign(proto, {
    showModal(this: HTMLDialogElement) {
      this.open = true;
    },
    close(this: HTMLDialogElement) {
      this.open = false;
    },
  });
  return () => {
    Reflect.deleteProperty(proto, "showModal");
    Reflect.deleteProperty(proto, "close");
  };
});

const hubs: PolicyHub[] = [];
afterEach(() => {
  document.body.replaceChildren();
  for (const hub of hubs.splice(0)) hub.commands.dispose();
});

/** A tool as the app host lists it: its window's title already in the desk's language. */
function manifest(id: string, name: string, title = name, more: Partial<AppManifest> = {}) {
  return {
    id,
    name,
    version: "1.0.0",
    kind: "ui",
    surfaces: [{ id: "main", title, titleMessage: "title", placement: "center" }],
    ...more,
  } as AppManifest;
}
function app(m: AppManifest, more: Partial<AppInfo> = {}): AppInfo {
  return {
    id: m.id,
    status: "ready",
    enabled: true,
    builtIn: true,
    revision: 1,
    manifest: m,
    ...more,
  };
}
const usage = manifest("endue.usage", "Usage");
const memory = manifest("endue.memory", "Memory");
const routines = manifest("endue.routines", "Routines");
const macWindows = manifest("endue.mac-windows", "Mac Windows");
const notes = manifest("endue.notes", "Notes");
const korean = [
  app(manifest("endue.usage", "Usage", "사용량")),
  app(manifest("endue.memory", "Memory", "기억")),
  app(manifest("desk.inspector", "Inspector", "인스펙터")),
];
/** An app that declares settings, so Settings › Apps draws a group for it. */
const declaring = (id: string, name: string) =>
  manifest(id, name, name, {
    contributes: { settings: { [`${id}.on`]: { kind: "boolean", default: true } } },
  });

async function hubOf(apps: AppInfo[]) {
  const core = browserCore({ manifests: [] });
  const hub = new PolicyHub(core.client);
  hubs.push(hub);
  await hub.readInit(core.client);
  hub.apply(apps);
  const preferences = new Preferences(hub.settings, core.client);
  return { hub, preferences, core };
}

const ids = (el: ParentNode | null) =>
  [...(el?.querySelectorAll<HTMLElement>("[data-tool]") ?? [])].map((row) => row.dataset.tool);
const rowOf = (el: ParentNode | null, id: string) =>
  el?.querySelector<HTMLElement>(`[data-tool="${id}"]`) ?? null;
const openOf = (el: ParentNode | null, id: string) =>
  el?.querySelector<HTMLButtonElement>(`[data-key="settings-open-tool-${id}"]`) ?? null;

describe("Settings, Apps, Eris's tools", () => {
  it("lists each installed tool by its window's name, in name order, with its line", () => {
    const el = erisToolsGroup({ apps: korean, language: "ko", platform: "mac", open: () => {} });
    expect(el?.querySelector("h3")?.textContent).toBe(ko["settingsUi.erisTools.title"]);
    expect(ids(el)).toEqual(["endue.memory", "endue.usage", "desk.inspector"]);
    const shown = (id: string) => [
      rowOf(el, id)?.querySelector(".settings-row-label > span")?.textContent,
      rowOf(el, id)?.querySelector(".settings-row-label > p")?.textContent,
      openOf(el, id)?.textContent,
    ];
    expect(shown("endue.memory")).toEqual([
      "기억",
      ko["settingsUi.erisTools.memory"],
      ko["settingsUi.erisTools.open"],
    ]);
    expect(shown("endue.usage")).toEqual([
      "사용량",
      ko["settingsUi.erisTools.usage"],
      ko["settingsUi.erisTools.open"],
    ]);
    expect(shown("desk.inspector")).toEqual([
      "인스펙터",
      ko["settingsUi.erisTools.inspector"],
      ko["settingsUi.erisTools.open"],
    ]);
  });

  it("opens a tool with desk.apps.open", async () => {
    const opened: string[] = [];
    const el = erisToolsGroup({
      apps: korean,
      language: "ko",
      platform: "mac",
      open: (id) => opened.push(id),
    });
    openOf(el, "endue.usage")?.click();
    expect(opened).toEqual(["endue.usage"]);

    // In the settings window: the window closes and the app opens as from the launcher's tile.
    const { hub, preferences, core } = await hubOf([app(usage)]);
    const ran: unknown[] = [];
    hub.commands.define("desk.apps.open", {
      title: "Open an app",
      owner: "desk",
      run: (args) => {
        ran.push(args);
      },
    });
    await hub.commands.settled();
    const root = document.createElement("div");
    document.body.append(root);
    const ctx = {
      hub,
      root,
      win: window,
      bridge: core.client,
      shortcuts: new ShortcutRouter({ platform: "other" }),
      share: () => undefined,
    } as unknown as DeskContext;
    const keys = installKeys(ctx, "en");
    const settings = installSettingsWindow(ctx, keys, preferences, "en");
    settings.open("apps");
    expect(settings.showing()).toBe("apps");
    openOf(root, "endue.usage")?.click();
    expect(settings.showing()).toBeUndefined();
    await vi.waitFor(() => expect(ran).toEqual([{ app: "endue.usage" }]));
    settings.dispose();
    keys.dispose();
  });

  it("says a turned-off tool is off and still opens it", () => {
    const opened: string[] = [];
    const el = erisToolsGroup({
      apps: [app(memory, { enabled: false }), app(usage)],
      language: "en",
      platform: "mac",
      open: (id) => opened.push(id),
    });
    expect(rowOf(el, "endue.memory")?.textContent).toContain(en["settingsUi.erisTools.off"]);
    expect(rowOf(el, "endue.usage")?.textContent).not.toContain(en["settingsUi.erisTools.off"]);
    openOf(el, "endue.memory")?.click();
    expect(opened).toEqual(["endue.memory"]);
  });

  it("says why a failed tool cannot open, without Open", () => {
    const el = erisToolsGroup({
      apps: [app(routines, { status: "failed", error: "Its entry file is missing." }), app(usage)],
      language: "en",
      platform: "mac",
      open: () => {},
    });
    const panel = rowOf(el, "endue.routines")?.querySelector('[role="alert"]');
    const said = en["settingsUi.erisTools.failed"];
    expect(panel?.querySelector(".desk-error-title")?.textContent).toBe(said);
    expect(panel?.querySelector("details pre")?.textContent).toBe("Its entry file is missing.");
    expect(openOf(el, "endue.routines")).toBeNull();
    expect(openOf(el, "endue.usage")).not.toBeNull();
    // A failure the host gave no reason for still says it cannot open.
    const bare = erisToolsGroup({
      apps: [app(routines, { status: "failed" })],
      language: "en",
      platform: "mac",
      open: () => {},
    });
    expect(rowOf(bare, "endue.routines")?.querySelector('[role="alert"]')?.textContent).toBe(said);
  });

  it("leaves out a tool that is not installed, and Mac Windows off macOS", () => {
    const apps = [app(usage), app(macWindows), app(notes)];
    const group = (platform: "mac" | "other", list = apps) =>
      erisToolsGroup({ apps: list, language: "en", platform, open: () => {} });
    expect(ids(group("mac"))).toEqual(["endue.mac-windows", "endue.usage"]);
    expect(ids(group("other"))).toEqual(["endue.usage"]);
    // With none of the eight left, the group is not drawn.
    expect(group("other", [app(macWindows), app(notes)])).toBeNull();
    expect(group("mac", [app(notes)])).toBeNull();
  });

  it("stands first in Settings › Apps", async () => {
    const order = (el: HTMLElement) =>
      [...el.children].map((child) =>
        child.matches("[data-group='eris-tools']")
          ? "tools"
          : child.matches(".settings-jump")
            ? "jump"
            : child.matches("[data-app]")
              ? `app:${(child as HTMLElement).dataset.app}`
              : child.matches(".settings-group-rows")
                ? "on-off"
                : child.className,
      );
    const opened: string[] = [];
    const openTool = (id: string) => opened.push(id);
    const withSettings = await hubOf([
      app(usage),
      app(declaring("endue.alpha", "Alpha")),
      app(declaring("endue.beta", "Beta")),
    ]);
    const full = appSettings({
      ...withSettings,
      language: "en",
      platform: "mac",
      openTool,
    });
    // The installed apps are above, in apps-manage.ts (ADR 0930): no row leads to another window.
    expect(order(full)).toEqual(["tools", "jump", "app:endue.alpha", "app:endue.beta"]);
    openOf(full, "endue.usage")?.click();
    expect(opened).toEqual(["endue.usage"]);

    const bare = await hubOf([app(usage)]);
    const none = appSettings({ ...bare, language: "en", platform: "mac", openTool });
    expect(order(none)).toEqual(["tools", "settings-footnote"]);
    // Without desk.apps.open there is nothing to open with: no group.
    const closed = appSettings({ ...bare, language: "en", platform: "mac" });
    expect(order(closed)).toEqual(["settings-footnote"]);
  });

  it("is found by the window's search", async () => {
    const { hub, preferences } = await hubOf(korean);
    expect(findSections("사용량")).not.toContain("apps");
    expect(findSections("사용량", declaredSearch(hub))).toContain("apps");
    expect(findSections("usage", declaredSearch(hub))).toContain("apps");
    expect(findSections(en["settingsUi.erisTools.title"], declaredSearch(hub))).toContain("apps");
    expect(findSections(ko["settingsUi.erisTools.title"], declaredSearch(hub))).toContain("apps");
    // Words typed narrow the group to the tools whose name, id or line holds them.
    const narrowed = (query: string) =>
      ids(
        appSettings({
          hub,
          preferences,
          language: "ko",
          platform: "mac",
          query,
          openTool: () => {},
        }),
      );
    expect(narrowed("usage")).toEqual(["endue.usage"]);
    expect(narrowed("기억")).toEqual(["endue.memory"]);
    // The section's own name narrows nothing.
    expect(narrowed("apps")).toEqual(["endue.memory", "endue.usage", "desk.inspector"]);
  });

  it("names the apps the launcher finds by name that open no file", () => {
    const model = readFileSync(join(repo, "apps/launcher/ui/model.js"), "utf8");
    const list = model.match(/export const TYPED = \[([^\]]*)\]/)?.[1] ?? "";
    const typed = [...list.matchAll(/"([^"]+)"/g)].map((m) => m[1] ?? "");
    expect(typed.length).toBeGreaterThan(8);
    const manifests = new Map(
      readdirSync(join(repo, "apps"), { withFileTypes: true })
        .filter((d) => d.isDirectory())
        .flatMap((d) => {
          try {
            const m = JSON.parse(readFileSync(join(repo, "apps", d.name, "app.json"), "utf8"));
            return [[m.id as string, m as AppManifest] as const];
          } catch {
            return [];
          }
        }),
    );
    const noFiles = typed.filter((id) => {
      const m = manifests.get(id);
      expect(m, `apps/*/app.json for ${id}`).toBeDefined();
      return !m?.contributes?.files;
    });
    expect(Object.keys(ERIS_TOOLS).sort()).toEqual(noFiles.sort());
    const folder = join(import.meta.dirname, "messages");
    for (const lang of LANGUAGES) {
      const catalog = JSON.parse(readFileSync(join(folder, `${lang}.json`), "utf8"));
      for (const key of Object.values(ERIS_TOOLS))
        expect(catalog[`settingsUi.erisTools.${key}`], `${lang} ${key}`).toMatch(/\S/);
    }
  });
});
