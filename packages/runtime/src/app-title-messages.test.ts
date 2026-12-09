import { type AppInfo, BridgeClient, browserStub } from "@endue-ai/bridge";
import { afterEach, expect, it, vi } from "vitest";
import { readTitleMessages } from "./app-title-messages";
import { AppHost } from "./apps";

const ID = "test.catalog";
const info = {
  id: ID,
  status: "ready",
  enabled: true,
  builtIn: false,
  revision: 1,
  manifest: {
    id: ID,
    name: "Catalog",
    version: "0.1.0",
    kind: "ui",
    entry: "ui/index.html",
    messages: "words",
    surfaces: [
      {
        id: "main",
        title: "Surface fallback",
        titleMessage: "catalog.window",
        placement: "center",
      },
    ],
    contributes: {
      commands: [
        { id: "test.catalog.open", title: "Fallback", titleMessage: "catalog.open" },
        { id: "test.catalog.read", title: "Fallback", titleMessage: "catalog.read" },
        { id: "test.catalog.legacy", title: "Literal" },
        { id: "test.catalog.missing", title: "Unlisted", titleMessage: "catalog.missing" },
      ],
    },
  },
} as AppInfo;

afterEach(() => vi.unstubAllGlobals());

it("keeps a list with literal titles on its existing synchronous path", () => {
  const apps = [{ ...info, manifest: { ...info.manifest, messages: undefined } } as AppInfo];
  const url = vi.fn();
  expect(readTitleMessages(url, () => "en")(apps)).toBe(apps);
  expect(url).not.toHaveBeenCalled();
});

/** A Korean desk's host over one app, as the core lists it, whose catalogs are served. */
function koreanDesk(listed: AppInfo) {
  const fetch = vi.fn(async (url: string) =>
    Response.json(
      url.includes("/ko.json")
        ? { "catalog.window": "카탈로그", "catalog.open": "열기" }
        : { "catalog.window": "Catalog", "catalog.open": "Open", "catalog.read": "Read" },
    ),
  );
  vi.stubGlobal("fetch", fetch);
  const stub = browserStub({
    "app.list": () => ({ apps: [listed] }),
    "app.setEnabled": ({ enabled }) => ({ app: { ...listed, enabled } }),
    "cmd.register": () => ({}),
    "cmd.unregister": () => ({}),
  });
  const open = vi.fn();
  const deps = {
    bridge: new BridgeClient(stub),
    win: { addEventListener() {}, removeEventListener() {} } as unknown as Window,
    open,
    close() {},
    reload() {},
    frame: () => null,
    language: () => "ko" as const,
  };
  const host = new AppHost(deps, {
    url: (app, path, revision, surface) =>
      `https://local.invalid/${surface}/${app}/${path}?v=${revision}`,
  });
  const titles = () =>
    stub.log.flatMap(({ request }) =>
      request.method === "cmd.register" ? [[request.params.id, request.params.title]] : [],
    );
  return { host, fetch, open, titles };
}

it("registers catalog command titles and opens the surface before an app frame can greet the desk", async () => {
  const { host, fetch, open, titles } = koreanDesk(info);
  try {
    await host.start();
    expect(titles()).toEqual([
      ["test.catalog.open", "열기"],
      ["test.catalog.read", "Read"],
      ["test.catalog.legacy", "Literal"],
      ["test.catalog.missing", "Unlisted"],
    ]);
    expect(open).toHaveBeenCalledWith(expect.objectContaining({ id: ID, title: "카탈로그" }));
    expect(fetch.mock.calls.map(([url]) => String(url)).sort()).toEqual([
      "https://local.invalid/main/test.catalog/words/en.json?v=1",
      "https://local.invalid/main/test.catalog/words/ko.json?v=1",
    ]);
  } finally {
    host.stop();
  }
});

it("an app that was off has its titles in the desk's language when it is opened", async () => {
  const { host, open, titles } = koreanDesk({ ...info, enabled: false });
  try {
    await host.start();
    expect(open).not.toHaveBeenCalled();
    await host.launch(ID);
    expect(open).toHaveBeenCalledWith(expect.objectContaining({ id: ID, title: "카탈로그" }));
    expect(titles()).toContainEqual(["test.catalog.open", "열기"]);
  } finally {
    host.stop();
  }
});
