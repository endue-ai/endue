// @vitest-environment jsdom
// The desk's language changes while apps are open: their windows take their titles in it (ADR 0458).
import type { AppManifest } from "@endue-ai/bridge";
import { afterEach, describe, expect, it, vi } from "vitest";
import { browserCore } from "./bridge/core";
import { Buffers } from "./buffers";
import { openApps } from "./frames/testing";
import { retitler } from "./retitle";
import { createRuntime } from "./runtime";
import { Store, sampleState } from "./shell/state";
import { appWindows } from "./surface/host";
import { testWindowManager } from "./wm/testing";
import { takeDesk } from "./wm/view";

const ID = "test.catalog";
const manifest: AppManifest = {
  id: ID,
  version: "0.1.0",
  kind: "ui",
  entry: "ui/index.html",
  messages: "messages",
  surfaces: [{ id: "main", title: "Catalog", titleMessage: "catalog.window", placement: "center" }],
  contributes: {
    commands: [{ id: `${ID}.open`, title: "Open", titleMessage: "catalog.open" }],
  },
};
const WORDS: Record<string, Record<string, string>> = {
  en: { "catalog.window": "Catalog", "catalog.open": "Open" },
  de: { "catalog.window": "Katalog", "catalog.open": "Öffnen" },
  ja: { "catalog.window": "カタログ", "catalog.open": "開く" },
};

afterEach(() => {
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

describe("an app's open window", () => {
  it("follows the desk's language: its section, its page's name, its buffer, its command", async () => {
    vi.stubGlobal("fetch", async (url: string) =>
      Response.json(WORDS[/(\w+)\.json/.exec(url)?.[1] ?? ""] ?? {}),
    );
    const root = document.createElement("div");
    document.body.append(root);
    const core = browserCore({ manifests: [manifest] });
    const runtime = createRuntime({
      root,
      bridge: core.client,
      language: "en",
      apps: { url: (id, path, revision) => `/apps/${id}/${path}?v=${revision}` },
    });
    await openApps(runtime);
    const shown = () => ({
      section: root.querySelector(`[data-surface="${ID}"] .desk-surface-title`)?.textContent,
      page: root.querySelector<HTMLElement>(`[data-surface="${ID}"] iframe`)?.title,
      buffer: runtime.buffers.get(`surface:${ID}`)?.name,
    });
    const all = (title: string) => ({ section: title, page: title, buffer: title });
    const command = () => runtime.commands.list().find((c) => c.id === `${ID}.open`)?.title;
    await vi.waitFor(() => expect(shown()).toEqual(all("Catalog")));
    for (const [language, title, open] of [
      ["de", "Katalog", "Öffnen"],
      ["ja", "カタログ", "開く"],
      ["en", "Catalog", "Open"],
    ] as const) {
      runtime.settings.set("desk.language", language);
      await vi.waitFor(() => expect(shown()).toEqual(all(title)));
      await vi.waitFor(() => expect(command()).toBe(open));
    }
    runtime.dispose();
  });

  it("keeps its place, and its page's smallest size", async () => {
    const store = new Store(sampleState("en", Date.parse("2026-11-15T09:00:00.000Z")));
    const wm = testWindowManager();
    wm.connect((published) => takeDesk(store, published));
    const host = appWindows(store, () => wm);
    const window = { minSize: { width: 320, height: 240 } };
    host.adopt({ id: ID, title: "Catalog", window }, {} as HTMLElement);
    host.adopt({ id: "test.other", title: "Other" }, {} as HTMLElement);
    await wm.edit([]);
    const before = structuredClone(store.get().adopted);
    host.retitle?.(ID, "Katalog");
    host.retitle?.("test.absent", "Katalog");
    await wm.edit([]);
    const byId = (a: { id: string }, b: { id: string }) => a.id.localeCompare(b.id);
    expect(store.get().adopted.toSorted(byId)).toEqual(
      before.map((a) => (a.id === ID ? { ...a, title: "Katalog" } : a)).sort(byId),
    );
  });

  it("keeps the name an app gave its buffer", () => {
    const buffers = new Buffers();
    const add = (app: string, name: string) =>
      buffers.add({ id: `surface:${app}`, name, app, modified: false, surface: true });
    add("a.one", "Catalog");
    add("a.two", "todo.txt");
    const surfaces = { retitle: vi.fn() };
    const retitle = retitler(surfaces, buffers);
    retitle("a.one", "Katalog", "Catalog");
    retitle("a.two", "Katalog", "Catalog");
    expect(["a.one", "a.two"].map((app) => buffers.get(`surface:${app}`)?.name)).toEqual([
      "Katalog",
      "todo.txt",
    ]);
    expect(surfaces.retitle.mock.calls).toEqual([
      ["a.one", "Katalog"],
      ["a.two", "Katalog"],
    ]);
  });
});
