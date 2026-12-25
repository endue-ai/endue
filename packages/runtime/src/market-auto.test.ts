// @vitest-environment jsdom
// Market apps that update by themselves (ADR 0914): an update the core marks automatic installs
// when the app has no open window, with the bundle and permissions its listing names, and is noted
// with Go back. An app in use waits for a later read; a failed install is left to the
// notice that asks; safe mode and desk.market.auto-update off install nothing. Go back is the
// person's.
import {
  BridgeClient,
  browserStub,
  type Language,
  type MarketListing,
  StubError,
  stubCommands,
} from "@endue-ai/bridge";
import { expect, it } from "vitest";
import { PolicyHub } from "./hub";
import {
  AUTO_UPDATE,
  GO_BACK_COMMAND,
  installMarketAuto,
  MARKET_AUTO_SETTINGS,
} from "./market-auto";
import type { NoticeInput } from "./notify";
import type { DeskContext } from "./policies/context";

const MARKET = "https://apps.market.test/index.json";
const CLOCK = "test.clock";
const SHA = "a".repeat(64);

function listing(given: Partial<MarketListing> = {}): MarketListing {
  return {
    market: MARKET,
    entry: {
      id: CLOCK,
      kind: "app",
      name: "Clock",
      version: "1.1.0",
      publisher: "Test",
      license: "MIT",
      url: "bundles/clock.desk-app",
      sha256: SHA,
      permissions: [{ permission: "ui:notify" }],
    },
    verified: true,
    signer: "market",
    state: "update",
    installed: "1.0.0",
    updates: "automatic",
    automatic: true,
    added: [],
    ...given,
  } as MarketListing;
}

interface Given {
  windows?: Set<string>;
  safe?: boolean;
  auto?: boolean;
  language?: Language;
  fail?: boolean;
}

function desk(given: Given = {}) {
  const windows = given.windows ?? new Set<string>();
  const order: string[] = [];
  const registry = stubCommands((event) => stub.emit(event));
  const stub = browserStub({
    ...registry.handlers,
    "app.install": (params) => {
      order.push(`install ${params.id}`);
      if (given.fail) throw new StubError("io_error", "the market did not answer");
      return {
        app: { id: params.id, status: "ready", enabled: true, builtIn: false, revision: 2 },
      };
    },
    "app.go_back": ({ app }) => {
      if (given.fail) throw new StubError("not_found", "no version is kept");
      return {
        app: { id: app, status: "ready", enabled: true, builtIn: false, revision: 3 },
        from: "1.1.0",
        to: "1.0.0",
      };
    },
  });
  const bridge = new BridgeClient(stub);
  const hub = new PolicyHub(bridge);
  hub.settings.setDefaults(MARKET_AUTO_SETTINGS);
  if (given.auto === false) hub.settings.set(AUTO_UPDATE, false);
  const ctx = {
    hub,
    bridge,
    language: () => given.language ?? "en",
    hasWindow: (id: string) => windows.has(id),
  } as unknown as DeskContext;
  const notices: NoticeInput[] = [];
  const auto = installMarketAuto(ctx, {
    notify: (n) => void notices.push(n),
    safe: given.safe === true,
  });
  const calls = (method: string) => stub.calls.filter((c) => c.method === method);
  return { auto, hub, notices, order, windows, calls };
}

it("installs an update with no window as its listing names it, and notes it with Go back", async () => {
  const d = desk();
  const updated = await d.auto.update([listing()]);
  expect([...updated]).toEqual([CLOCK]);
  expect(d.order).toEqual([`install ${CLOCK}`]);
  expect(d.calls("app.install")[0]?.params).toEqual({
    id: CLOCK,
    market: MARKET,
    accept: [{ permission: "ui:notify" }],
    sha256: SHA,
    // Settings › Apps says it came by itself (ADR 0930).
    why: "automatic",
    scope: { permission: "app:manage" },
  });
  expect(d.notices).toEqual([
    {
      caller: "desk",
      level: "info",
      title: "Clock updated to 1.1.0",
      body: "It asks for nothing new. Go back returns to 1.0.0.",
      actions: [{ label: "Go back", command: GO_BACK_COMMAND, args: { app: CLOCK } }],
    },
  ]);
});

it("leaves an app with a window, and updates it at a later read once the window is gone", async () => {
  const d = desk({ windows: new Set([CLOCK]) });
  expect([...(await d.auto.update([listing()]))]).toEqual([]);
  expect(d.calls("app.install")).toEqual([]);
  d.windows.clear();
  expect([...(await d.auto.update([listing()]))]).toEqual([CLOCK]);
  expect(d.calls("app.install")).toHaveLength(1);
});

it("counts a failed install as not updated and says nothing of it", async () => {
  const d = desk({ fail: true });
  expect([...(await d.auto.update([listing()]))]).toEqual([]);
  expect(d.notices).toEqual([]);
});

it("installs only what the core marked automatic", async () => {
  const d = desk();
  const left = [
    listing({ automatic: undefined }),
    listing({ automatic: false }),
    listing({ updates: "pinned", automatic: undefined }),
  ];
  expect([...(await d.auto.update(left))]).toEqual([]);
  expect(d.calls("app.install")).toEqual([]);
});

it("installs nothing in safe mode or with automatic updates off", async () => {
  for (const given of [{ safe: true }, { auto: false }]) {
    const d = desk(given);
    expect([...(await d.auto.update([listing()]))]).toEqual([]);
    expect(d.calls("app.install")).toEqual([]);
  }
});

it("goes back for the person only, and says so; without an app it opens Settings, Market", async () => {
  const d = desk();
  const opened: unknown[] = [];
  d.hub.commands.define("desk.market.open", {
    title: "Market",
    owner: "desk",
    run: () => void opened.push(true),
  });
  await d.hub.commands.settled();
  await expect(d.hub.commands.run(GO_BACK_COMMAND, { app: CLOCK }, "agent:eris")).rejects.toThrow();
  expect(d.calls("app.go_back")).toEqual([]);
  await d.hub.commands.run(GO_BACK_COMMAND, { app: CLOCK });
  expect(d.calls("app.go_back")[0]?.params).toEqual({
    app: CLOCK,
    scope: { permission: "app:manage" },
  });
  expect(d.notices.at(-1)).toMatchObject({ caller: "desk", title: `${CLOCK} went back to 1.0.0` });
  await d.hub.commands.run(GO_BACK_COMMAND);
  expect(opened).toEqual([true]);
});

it("says once, to the gesture that asked, why it did not go back", async () => {
  const d = desk({ fail: true });
  await d.hub.commands.settled();
  await expect(d.hub.commands.run(GO_BACK_COMMAND, { app: CLOCK })).rejects.toThrow(
    `${CLOCK} did not go back. That version can no longer be used.`,
  );
  expect(d.notices).toEqual([]);
});

it("says it in the desk's language", async () => {
  const d = desk({ language: "ko" });
  await d.auto.update([listing()]);
  expect(d.notices[0]).toMatchObject({
    title: "Clock: 1.1.0 버전으로 업데이트했습니다",
    body: "새로 허용할 것은 없습니다. 되돌리면 1.0.0 버전으로 돌아갑니다.",
    actions: [{ label: "되돌리기" }],
  });
});

it("declares its setting, on by default", () => {
  expect(MARKET_AUTO_SETTINGS[AUTO_UPDATE]).toMatchObject({ kind: "boolean", default: true });
});
