import { type AppInfo, BridgeClient, browserStub, type Language } from "@endue-ai/bridge";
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
        title: "Catalog",
        titleMessage: "catalog.window",
        placement: "center",
      },
    ],
    contributes: {
      commands: [
        { id: "test.catalog.open", title: "Open", titleMessage: "catalog.open" },
        { id: "test.catalog.read", title: "Read", titleMessage: "catalog.read" },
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
  expect(readTitleMessages(url, () => "ko").list(apps)).toEqual(apps);
  expect(url).not.toHaveBeenCalled();
});

it("English titles are the manifest's: no catalog is read for them", () => {
  const url = vi.fn();
  expect(readTitleMessages(url, () => "en").list([info])).toEqual([info]);
  expect(url).not.toHaveBeenCalled();
});

it("reads the language's file of every app at once, and again only for a new revision", async () => {
  const held: (() => void)[] = [];
  const fetch = vi.fn(async (_url: string) => {
    await new Promise<void>((resolve) => held.push(resolve));
    return Response.json({ "catalog.window": "카탈로그" });
  });
  vi.stubGlobal("fetch", fetch);
  const apps = Array.from({ length: 50 }, (_, n) => ({ ...info, id: `test.app-${n}` }));
  const { list } = readTitleMessages(
    (app, path, revision) => `${app}/${path}?v=${revision}`,
    () => "ko",
  );
  const first = list(apps);
  expect(fetch).toHaveBeenCalledTimes(50);
  expect(fetch).toHaveBeenCalledWith("test.app-0/words/ko.json?v=1");
  for (const read of held) read();
  for (const { manifest } of await first) expect(manifest?.surfaces?.[0]?.title).toBe("카탈로그");
  // Read, the titles are there without waiting.
  expect(list(apps)).toBeInstanceOf(Array);
  expect(fetch).toHaveBeenCalledTimes(50);
  const updated = list(apps.map((app, n) => (n === 7 ? { ...app, revision: 2 } : app)));
  expect(fetch).toHaveBeenCalledTimes(51);
  expect(fetch).toHaveBeenLastCalledWith("test.app-7/words/ko.json?v=2");
  held.at(-1)?.();
  await updated;
});

it("a start does not wait for slow catalogs: its titles are the manifest's until they come", async () => {
  let serve = () => {};
  const served = new Promise<void>((resolve) => {
    serve = resolve;
  });
  const { host, open, titles, retitled } = koreanDesk(info, served);
  try {
    await host.start();
    expect(open).toHaveBeenCalledWith(expect.objectContaining({ id: ID, title: "Catalog" }));
    expect(titles()).toContainEqual(["test.catalog.open", "Open"]);
    expect(retitled).not.toHaveBeenCalled();
    // Listed again meanwhile: the titles still change once.
    await host.reconcile();
    serve();
    await vi.waitFor(() => expect(retitled).toHaveBeenCalled());
    expect(titles()).toContainEqual(["test.catalog.open", "열기"]);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(retitled.mock.calls).toEqual([[ID, "카탈로그", "Catalog"]]);
  } finally {
    host.stop();
  }
});

/** What the desk does between listing its apps and opening a window of one. */
interface Meanwhile {
  /** At the start: which windows come back. */
  start?: () => Promise<void>;
  /** On a launch: the app is turned on. */
  enable?: () => Promise<void>;
}

/** A Korean desk's host over one app, as the core lists it, whose catalogs are served. */
function koreanDesk(listed: AppInfo, served?: Promise<void>, meanwhile: Meanwhile = {}) {
  const fetch = vi.fn(async (_url: string) => {
    await served;
    return Response.json({ "catalog.window": "카탈로그", "catalog.open": "열기" });
  });
  vi.stubGlobal("fetch", fetch);
  const stub = browserStub({
    "app.list": () => ({ apps: [listed] }),
    "app.setEnabled": async ({ enabled }) => {
      await meanwhile.enable?.();
      return { app: { ...listed, enabled } };
    },
    "cmd.register": () => ({}),
    "cmd.unregister": () => ({}),
  });
  const open = vi.fn();
  const retitled = vi.fn();
  const deps = {
    bridge: new BridgeClient(stub),
    win: { addEventListener() {}, removeEventListener() {} } as unknown as Window,
    open,
    close() {},
    reload() {},
    frame: () => null,
    language: () => "ko" as const,
    retitle: retitled,
    atStart: async () => {
      await meanwhile.start?.();
      return { windows: new Map(), asleep: new Set<string>() };
    },
  };
  const host = new AppHost(deps, {
    url: (app, path, revision, surface) =>
      `https://local.invalid/${surface}/${app}/${path}?v=${revision}`,
  });
  const titles = () =>
    stub.log.flatMap(({ request }) =>
      request.method === "cmd.register" ? [[request.params.id, request.params.title]] : [],
    );
  return { host, fetch, open, titles, retitled };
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
    expect(fetch.mock.calls).toEqual([
      ["https://local.invalid/main/test.catalog/words/ko.json?v=1"],
    ]);
  } finally {
    host.stop();
  }
});

it("a change of the desk's language changes the titles of open windows and registered commands", async () => {
  const words: Record<string, Record<string, string>> = {
    ko: { "catalog.window": "카탈로그", "catalog.open": "열기", "catalog.read": "읽기" },
    ja: { "catalog.window": "カタログ", "catalog.open": "開く", "catalog.read": "読む" },
  };
  vi.stubGlobal("fetch", async (url: string) =>
    Response.json(words[/(\w+)\.json/.exec(url)?.[1] ?? ""] ?? {}),
  );
  const stub = browserStub({
    "app.list": () => ({ apps: [info] }),
    "cmd.register": () => ({}),
    "cmd.unregister": () => ({}),
  });
  let language: Language = "ko";
  let changed = () => {};
  const retitled = vi.fn();
  const listed = vi.fn();
  const host = new AppHost(
    {
      bridge: new BridgeClient(stub),
      win: { addEventListener() {}, removeEventListener() {} } as unknown as Window,
      open() {},
      close() {},
      reload() {},
      frame: () => null,
      listed,
      language: () => language,
      onLanguage: (listener) => {
        changed = listener;
      },
      retitle: retitled,
    },
    { url: (app, path) => `https://local.invalid/${app}/${path}` },
  );
  let seen = 0;
  const registered = () => {
    const log = stub.log.slice(seen);
    seen = stub.log.length;
    return log.flatMap(({ request }) =>
      request.method === "cmd.register" ? [[request.params.id, request.params.title]] : [],
    );
  };
  try {
    await host.start();
    const second = host.another(ID);
    registered();
    language = "ja";
    changed();
    await vi.waitFor(() => expect(retitled).toHaveBeenCalledTimes(2));
    expect(retitled.mock.calls).toEqual([
      [ID, "カタログ", "카탈로그"],
      [second, "カタログ", "카탈로그"],
    ]);
    // Only the titles a catalog holds are registered again.
    expect(registered()).toEqual([
      ["test.catalog.open", "開く"],
      ["test.catalog.read", "読む"],
      ["test.catalog.missing", "Unlisted"],
    ]);
    const [last] = listed.mock.lastCall as [AppInfo[]];
    expect(last[0]?.manifest?.surfaces?.[0]?.title).toBe("カタログ");

    // Closed for the session, the app has no window left; its commands still follow.
    for (const key of [ID, second]) host.unmount(key);
    retitled.mockClear();
    registered();
    language = "en";
    changed();
    await vi.waitFor(() =>
      expect(registered().map(([, title]) => title)).toEqual(["Open", "Read", "Unlisted"]),
    );
    expect(retitled).not.toHaveBeenCalled();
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

it.each([
  ["brought back at the start", true, "start"],
  ["turned on by a launch", false, "enable"],
] as const)(
  "an app %s has its titles in the desk's language when its catalog comes in just before its window",
  async (_how, enabled, during) => {
    let serve = () => {};
    const served = new Promise<void>((resolve) => {
      serve = resolve;
    });
    // The apps were listed without the catalog: it is in, and every open window renamed, by the end.
    const read = async () => {
      serve();
      await new Promise((resolve) => setTimeout(resolve, 20));
    };
    const { host, open, titles } = koreanDesk({ ...info, enabled }, served, { [during]: read });
    try {
      await host.start();
      await host.launch(ID);
      expect(open.mock.calls).toEqual([[expect.objectContaining({ id: ID, title: "카탈로그" })]]);
      const last = titles().filter(([id]) => id === "test.catalog.open");
      expect(last.at(-1)).toEqual(["test.catalog.open", "열기"]);
    } finally {
      host.stop();
    }
  },
);
