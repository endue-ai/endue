// Installed market apps their market withdrew (ADR 0915): each read names them (market.list's
// `withdrawn`), and the desk tells each app and version once, as a warning with its market's
// reason, Go back when an earlier version is kept, and Show. The versions told are kept in the
// store, so a later read or a restart does not tell them again.
import {
  BridgeClient,
  browserStub,
  type Language,
  type MarketWithdrawn,
  StubError,
} from "@endue-ai/bridge";
import { expect, it } from "vitest";
import { GO_BACK_COMMAND } from "./market-auto";
import { tellWithdrawn, WITHDRAWN_TOLD_KEY } from "./market-withdrawn";
import type { NoticeInput } from "./notify";
import type { DeskContext } from "./policies/context";

const MARKET = "https://apps.market.test/index.json";

function gone(app: string, version: string, given: Partial<MarketWithdrawn> = {}): MarketWithdrawn {
  return { app, version, market: MARKET, reason: "it deletes your alarms", ...given };
}

function world(language: Language = "en", failStore = false) {
  const store = new Map<string, unknown>();
  const stub = browserStub({
    "store.get": ({ key }) => {
      if (failStore) throw new StubError("internal", "store.json is busy");
      return store.has(key) ? { value: structuredClone(store.get(key)) } : {};
    },
    "store.set": ({ key, value }) => {
      store.set(key, structuredClone(value));
      return {};
    },
  });
  const apps = [
    { id: "market.clock", manifest: { name: "Clock" } },
    { id: "market.timer", manifest: { name: "Timer" } },
  ];
  const ctx = {
    hub: { apps },
    bridge: new BridgeClient(stub),
    language: () => language,
  } as unknown as DeskContext;
  const notices: NoticeInput[] = [];
  /** A start of the desk: what it tells, from the store as it is now. */
  const start = () => tellWithdrawn(ctx, (n) => void notices.push(n));
  return { store, notices, start };
}

it("tells each withdrawn app once, with its reason, Go back when a version is kept, and Show", async () => {
  const w = world();
  const tell = w.start();
  await tell([gone("market.clock", "1.1.0", { previous: "1.0.0" }), gone("market.timer", "2.0.0")]);
  expect(w.notices).toEqual([
    {
      caller: "desk",
      level: "warning",
      title: "Clock 1.1.0 is turned off",
      body: "Its market withdrew this version: it deletes your alarms",
      actions: [
        { label: "Go back to 1.0.0", command: GO_BACK_COMMAND, args: { app: "market.clock" } },
        { label: "Show", command: "desk.market.open" },
      ],
    },
    {
      caller: "desk",
      level: "warning",
      title: "Timer 2.0.0 is turned off",
      body: "Its market withdrew this version: it deletes your alarms",
      actions: [{ label: "Show", command: "desk.market.open" }],
    },
  ]);
  expect(w.store.get(WITHDRAWN_TOLD_KEY)).toEqual(["market.clock@1.1.0", "market.timer@2.0.0"]);
});

it("does not tell a version again at a later read or after a restart, and forgets what is over", async () => {
  const w = world();
  const first = w.start();
  await first([gone("market.clock", "1.1.0")]);
  await first([gone("market.clock", "1.1.0")]);
  await w.start()([gone("market.clock", "1.1.0")]);
  expect(w.notices).toHaveLength(1);
  // Clock went back; Timer's version is withdrawn now.
  await w.start()([gone("market.timer", "2.0.0")]);
  expect(w.notices.map((n) => n.title)).toEqual([
    "Clock 1.1.0 is turned off",
    "Timer 2.0.0 is turned off",
  ]);
  expect(w.store.get(WITHDRAWN_TOLD_KEY)).toEqual(["market.timer@2.0.0"]);
  await w.start()([]);
  expect(w.store.get(WITHDRAWN_TOLD_KEY)).toEqual([]);
});

it("says nothing and keeps nothing when nothing is withdrawn", async () => {
  const w = world();
  await w.start()([]);
  expect(w.notices).toEqual([]);
  expect(w.store.has(WITHDRAWN_TOLD_KEY)).toBe(false);
});

it("names an app it does not know by its id, and says it in the desk's language", async () => {
  const w = world("ko");
  await w.start()([gone("market.other", "1.0.0", { previous: "0.9.0", reason: "보안 문제" })]);
  expect(w.notices[0]).toMatchObject({
    title: "market.other 1.0.0 버전을 껐습니다",
    body: "마켓이 이 버전을 회수했습니다: 보안 문제",
    actions: [{ label: "0.9.0 버전으로 되돌리기" }, { label: "보기" }],
  });
});

it("tells once in this start when the store cannot be read", async () => {
  const w = world("en", true);
  const tell = w.start();
  await tell([gone("market.clock", "1.1.0")]);
  await tell([gone("market.clock", "1.1.0")]);
  expect(w.notices).toHaveLength(1);
});
