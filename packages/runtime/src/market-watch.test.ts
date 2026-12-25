// Noticing new versions of market apps (ADR 0913): the desk reads the markets 30 s after start and
// every four hours spread ± 10 %, sooner after a failure, and says quietly once per new version
// that market apps have one. Official apps, versions it cannot run, unchecked code and a version
// gone back from are not counted; a setting turns the notice off, never the reading.
import {
  BridgeClient,
  browserStub,
  type Language,
  type MarketListing,
  type MarketWithdrawn,
  StubError,
} from "@endue-ai/bridge";
import { expect, it } from "vitest";
import { someText } from "./briefing/words";
import { ManualClock } from "./clock";
import {
  installMarketWatch,
  MARKET_WATCH_SETTINGS,
  nextWait,
  TOLD_KEY,
  UPDATE_NOTICES,
  updatesOf,
  WATCH_BACKOFF,
  WATCH_EVERY,
  WATCH_START,
} from "./market-watch";
import type { NoticeInput } from "./notify";
import type { DeskContext } from "./policies/context";

const MARKET = "https://apps.market.test/index.json";
const RELEASE = "https://releases.endue.ai/desk/apps.json";

/** A market's listing of `id` at `version`, `installed` the version this desk has. */
function listing(id: string, version: string, given: Partial<MarketListing> = {}): MarketListing {
  return {
    market: MARKET,
    entry: {
      id,
      kind: "app",
      name: id.replace(/^.*\./, "").replace(/^./, (c) => c.toUpperCase()),
      version,
      publisher: "Test",
      license: "MIT",
      url: `bundles/${id}-${version}.desk-app`,
      sha256: "0".repeat(64),
      permissions: [],
    },
    verified: true,
    signer: "market",
    state: "update",
    installed: "1.0.0",
    added: [],
    ...given,
  } as MarketListing;
}

interface Start {
  entries?: MarketListing[];
  language?: Language;
  safe?: boolean;
  notices?: boolean;
  fail?: Array<"market.list" | "store.get" | "store.set">;
  jitter?: number;
  /** The apps the automatic updates installed at each read (ADR 0914). */
  updated?: string[];
  /** The installed apps market.list names as withdrawn (ADR 0915). */
  withdrawn?: MarketWithdrawn[];
}

/** One desk across starts: its store, its reads and its notices. */
function world() {
  const store = new Map<string, unknown>();
  let entries: MarketListing[] = [];
  let failing: Start["fail"] = [];
  const reads: number[] = [];
  function start(given: Start = {}) {
    entries = given.entries ?? entries;
    failing = given.fail ?? [];
    const clock = new ManualClock();
    const stub = browserStub({
      "market.list": () => {
        reads.push(clock.now());
        if (failing?.includes("market.list")) throw new StubError("io_error", "offline");
        return { entries: structuredClone(entries), problems: [], withdrawn: given.withdrawn };
      },
      "store.get": ({ key }) => {
        if (failing?.includes("store.get")) throw new StubError("internal", "store.json is busy");
        return store.has(key) ? { value: structuredClone(store.get(key)) } : {};
      },
      "store.set": ({ key, value }) => {
        if (failing?.includes("store.set")) throw new StubError("internal", "store.json is busy");
        store.set(key, structuredClone(value));
        return {};
      },
    });
    const bridge = new BridgeClient(stub);
    const values = new Map<string, unknown>([[UPDATE_NOTICES, given.notices ?? true]]);
    const settings = { get: <T>(key: string, fallback?: T) => (values.get(key) ?? fallback) as T };
    const hub = { settings };
    const language = () => given.language ?? "en";
    const ctx = { hub, bridge, clock, language } as unknown as DeskContext;
    const notices: NoticeInput[] = [];
    const notify = (notice: NoticeInput) => void notices.push(notice);
    const jitter = () => given.jitter ?? 0;
    const auto = given.updated ? { update: async () => new Set(given.updated) } : undefined;
    const off = installMarketWatch(ctx, { notify, safe: given.safe === true, jitter, auto });
    /** Move the clock and let the reads and the store settle. */
    const pass = async (ms: number) => {
      clock.advance(ms);
      for (let i = 0; i < 20; i++) await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 5));
    };
    const set = (next: MarketListing[]) => {
      entries = next;
    };
    const fail = (next: Start["fail"]) => {
      failing = next;
    };
    return { clock, notices, pass, set, fail, off, calls: stub.calls };
  }
  return { store, reads, start };
}

const CLOCK = "test.clock";
const NOTES = "test.notes";
const PAINT = "test.paint";
const TIMER = "test.timer";

it("waits the updater's schedule: 30 s after start, four hours ± 10 %, sooner after a failure", () => {
  expect(WATCH_START).toBe(30_000);
  expect(WATCH_EVERY).toBe(4 * 60 * 60 * 1000);
  expect(WATCH_BACKOFF).toEqual([60_000, 5 * 60_000, 30 * 60_000]);
  expect(nextWait(0, 0)).toBe(WATCH_EVERY);
  expect(nextWait(0, 1)).toBe(WATCH_EVERY * 1.1);
  expect(nextWait(0, -1)).toBe(WATCH_EVERY * 0.9);
  expect(nextWait(0, 7)).toBe(WATCH_EVERY * 1.1);
  expect([1, 2, 3, 4, 9].map((failures) => nextWait(failures, 0))).toEqual([
    60_000,
    5 * 60_000,
    30 * 60_000,
    WATCH_EVERY,
    WATCH_EVERY,
  ]);
});

it("reads 30 s after start, then every four hours spread, and stops once disposed", async () => {
  const w = world();
  const s = w.start({ entries: [], jitter: 0.5 });
  await s.pass(WATCH_START - 1);
  expect(w.reads).toEqual([]);
  await s.pass(1);
  expect(w.reads).toEqual([WATCH_START]);
  await s.pass(WATCH_EVERY * 1.05 - 1);
  expect(w.reads).toHaveLength(1);
  await s.pass(1);
  expect(w.reads).toEqual([WATCH_START, WATCH_START + WATCH_EVERY * 1.05]);
  s.off();
  await s.pass(WATCH_EVERY * 2);
  expect(w.reads).toHaveLength(2);
});

it("after a failed read tries again after 1, 5 and 30 minutes, then four hours", async () => {
  const w = world();
  const s = w.start({ entries: [listing(CLOCK, "1.1.0")], fail: ["market.list"] });
  await s.pass(WATCH_START);
  await s.pass(60_000);
  await s.pass(5 * 60_000);
  await s.pass(30 * 60_000);
  await s.pass(WATCH_EVERY);
  const gaps = w.reads.slice(1).map((at, i) => at - (w.reads[i] ?? 0));
  expect(gaps).toEqual([60_000, 5 * 60_000, 30 * 60_000, WATCH_EVERY]);
  expect(s.notices).toEqual([]);
  s.fail([]);
  await s.pass(WATCH_EVERY);
  expect(s.notices).toHaveLength(1);
});

it("tells two updates once, quietly, by name with Show", async () => {
  const w = world();
  const s = w.start({ entries: [listing(CLOCK, "1.1.0"), listing(NOTES, "2.0.0")] });
  await s.pass(WATCH_START);
  expect(s.notices).toEqual([
    {
      caller: "desk",
      level: "info",
      title: `New versions available: ${someText("en", ["Clock", "Notes"], 3)}`,
      body: "Nothing is installed until you choose it.",
      actions: [{ label: "Show", command: "desk.market.open" }],
    },
  ]);
  await s.pass(WATCH_EVERY);
  expect(s.notices).toHaveLength(1);
  expect(w.store.get(TOLD_KEY)).toEqual([`${CLOCK}@1.1.0`, `${NOTES}@2.0.0`]);
});

it("does not tell the same versions after a restart, and tells a newer one", async () => {
  const w = world();
  const first = w.start({ entries: [listing(CLOCK, "1.1.0"), listing(NOTES, "2.0.0")] });
  await first.pass(WATCH_START);
  first.off();
  const again = w.start();
  await again.pass(WATCH_START);
  expect(again.notices).toEqual([]);
  again.set([listing(CLOCK, "1.2.0"), listing(NOTES, "2.0.0")]);
  await again.pass(WATCH_EVERY);
  expect(again.notices.map((n) => n.title)).toEqual([
    `New versions available: ${someText("en", ["Clock", "Notes"], 3)}`,
  ]);
  expect(w.store.get(TOLD_KEY)).toEqual([`${CLOCK}@1.2.0`, `${NOTES}@2.0.0`]);
});

it("counts only market apps it could install now", () => {
  const counted = updatesOf([
    listing(CLOCK, "1.1.0"),
    listing("endue.ports", "0.9.0", { signer: "release", market: RELEASE }),
    listing(NOTES, "2.0.0", { needs: "0.9.0" }),
    listing(PAINT, "3.0.0", { verified: false, signer: undefined }),
    listing(TIMER, "1.0.0", { state: "installed" }),
    listing("test.new", "1.0.0", { state: "available", installed: undefined }),
    listing("test.theme", "2.0.0", { entry: { ...listing("x", "1").entry, kind: "theme" } }),
  ]);
  expect(counted.map((l) => l.entry.id)).toEqual([CLOCK]);
});

it("names three apps and how many more", async () => {
  const w = world();
  const ids = [CLOCK, NOTES, PAINT, TIMER];
  const s = w.start({ entries: ids.map((id) => listing(id, "9.0.0")) });
  await s.pass(WATCH_START);
  const names = someText("en", ["Clock", "Notes", "Paint", "Timer"], 3);
  expect(names).toContain("1");
  expect(s.notices[0]?.title).toBe(`New versions available: ${names}`);
});

it("says it in the desk's language", async () => {
  const w = world();
  const s = w.start({ entries: [listing(CLOCK, "1.1.0")], language: "ko" });
  await s.pass(WATCH_START);
  expect(s.notices[0]).toMatchObject({
    title: "새 버전이 나온 앱: Clock",
    body: "직접 고르기 전에는 아무것도 설치하지 않습니다.",
    actions: [{ label: "보기", command: "desk.market.open" }],
  });
});

it("still reads in safe mode and with the notices off, and tells nothing", async () => {
  for (const given of [{ safe: true }, { notices: false }]) {
    const w = world();
    const s = w.start({ entries: [listing(CLOCK, "1.1.0")], ...given });
    await s.pass(WATCH_START);
    expect(w.reads).toEqual([WATCH_START]);
    expect(s.notices).toEqual([]);
    expect(w.store.has(TOLD_KEY)).toBe(false);
  }
});

it("tells once in this start when the store cannot be read or written", async () => {
  for (const fail of [["store.get"], ["store.set"]] as const) {
    const w = world();
    const s = w.start({ entries: [listing(CLOCK, "1.1.0")], fail: [...fail] });
    await s.pass(WATCH_START);
    await s.pass(WATCH_EVERY);
    expect(s.notices).toHaveLength(1);
  }
});

it("asks the core for the market list and the store only", async () => {
  const w = world();
  const s = w.start({ entries: [listing(CLOCK, "1.1.0")] });
  await s.pass(WATCH_START);
  const methods = new Set(s.calls.map((c) => c.method));
  expect(methods).toEqual(new Set(["market.list", "store.get", "store.set"]));
  const list = s.calls.find((c) => c.method === "market.list");
  expect(Object.keys((list?.params ?? {}) as object)).toEqual(["scope"]);
});

it("declares its setting, on by default", () => {
  expect(MARKET_WATCH_SETTINGS[UPDATE_NOTICES]).toMatchObject({ kind: "boolean", default: true });
});

it("does not tell a pinned app's update", async () => {
  const w = world();
  const s = w.start({ entries: [listing(CLOCK, "1.1.0", { updates: "pinned" })] });
  await s.pass(WATCH_START);
  expect(s.notices).toEqual([]);
});

it("does not tell an update installed by itself, and tells the one it could not install", async () => {
  const w = world();
  const entries = [
    listing(CLOCK, "1.1.0", { automatic: true }),
    listing(NOTES, "2.0.0", { automatic: true }),
  ];
  const s = w.start({ entries, updated: [CLOCK] });
  await s.pass(WATCH_START);
  expect(s.notices.map((n) => n.title)).toEqual(["New versions available: Notes"]);
});

it("tells an app its market withdrew, even with update notices off and in safe mode", async () => {
  const w = world();
  const withdrawn = [
    { app: "market.clock", version: "1.1.0", market: MARKET, reason: "broken", previous: "1.0.0" },
  ];
  const s = w.start({ entries: [], withdrawn, notices: false, safe: true });
  await s.pass(WATCH_START);
  expect(s.notices.map((n) => [n.level, n.title])).toEqual([
    ["warning", "market.clock 1.1.0 is turned off"],
  ]);
});
