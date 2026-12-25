// Going back after a bad update (#1949, ADR 0912): the third failed start of a market app's version
// asks the core for the version its update replaced; when one is kept the app goes back, its
// quarantine lets go and the desk says so in the desk's language; when none is, the quarantine notice
// is as it was.
import type { Language } from "@endue-ai/bridge";
import { describe, expect, it, vi } from "vitest";
import { ManualClock } from "./clock";
import type { NoticeInput } from "./notify";
import type { DeskContext } from "./policies/context";
import { FAILURES_KEY, QUARANTINED_KEY } from "./quarantine";
import { installStart } from "./start";
import { goBack, wentBack } from "./start-back";

const APP = "market.clock";
const LANGUAGES: Language[] = ["en", "ko", "ja", "zh", "fr", "de"];

/** A bridge whose store lives across starts and whose app.go_back answers `back` (or refuses). */
function fakeBridge(back: { from: string; to: string } | Error) {
  const store = new Map<string, unknown>();
  const calls: Array<{ method: string; params: unknown }> = [];
  const call = vi.fn(async (method: string, params: { key?: string; value?: unknown }) => {
    calls.push({ method, params });
    if (method === "store.get") return { value: store.get(params.key ?? "") };
    if (method === "store.set") return void store.set(params.key ?? "", params.value);
    if (method === "app.go_back") {
      if (back instanceof Error) throw back;
      return { app: { id: APP }, ...back };
    }
    if (method === "app.list") return { apps: [] };
    throw new Error(`${method} is not in this test`);
  });
  return { store, calls, client: { call, onEvent: () => () => {}, onRefused: () => () => {} } };
}

/** One desk start with `market.clock` 1.1.0 listed: its frame fails once. */
async function failedStart(bridge: ReturnType<typeof fakeBridge>, language: Language = "en") {
  const notices: NoticeInput[] = [];
  const unmount = vi.fn();
  const hub = {
    apps: [{ id: APP, enabled: true, manifest: { name: "Clock", version: "1.1.0" } }],
    commands: { define: () => () => {}, run: async () => {} },
    onPolicy: () => () => {},
  };
  const ctx = {
    hub,
    bridge: bridge.client,
    clock: new ManualClock(),
    unmount,
    language: () => language,
  } as unknown as DeskContext;
  const start = installStart(ctx, { notify: (n) => void notices.push(n), save: async () => {} });
  start.outcome(APP, false);
  await vi.waitFor(() => expect(bridge.store.has(FAILURES_KEY)).toBe(true));
  // The quarantine's writes and what follows them settle.
  for (let turn = 0; turn < 10; turn++) await Promise.resolve();
  await new Promise((resolve) => setTimeout(resolve, 0));
  start.dispose();
  return { notices, unmount };
}

describe("goBack", () => {
  it("goes back, lets the quarantine go and says which version it went back to", async () => {
    const bridge = fakeBridge({ from: "1.1.0", to: "1.0.0" });
    const notices: NoticeInput[] = [];
    const release = vi.fn(async () => {});
    const done = await goBack(APP, "Clock", {
      bridge: bridge.client as never,
      language: () => "en",
      notify: (n) => void notices.push(n),
      release,
    });
    expect(done).toBe(true);
    expect(bridge.calls).toEqual([
      { method: "app.go_back", params: { app: APP, scope: { permission: "app:manage" } } },
    ]);
    expect(release).toHaveBeenCalledWith(APP);
    expect(notices).toEqual([
      {
        caller: "desk",
        title: "Clock went back to 1.0.0",
        body: "1.1.0 failed to start three times. It is not offered again until a newer version comes out.",
        level: "warning",
      },
    ]);
  });

  it("changes nothing and says nothing when the core keeps no version", async () => {
    const bridge = fakeBridge(new Error("no earlier version of market.clock is kept"));
    const notices: NoticeInput[] = [];
    const release = vi.fn(async () => {});
    const deps = { bridge: bridge.client as never, language: () => "en" as const, release };
    const done = await goBack(APP, "Clock", { ...deps, notify: (n) => void notices.push(n) });
    expect(done).toBe(false);
    expect(release).not.toHaveBeenCalled();
    expect(notices).toEqual([]);
  });

  it("says it in every language of the desk, naming both versions", () => {
    for (const language of LANGUAGES) {
      const notice = wentBack("시계 앱 Clock", { from: "2.0.0-beta.1", to: "1.9.9" }, language);
      expect(notice.title, language).toContain("시계 앱 Clock");
      expect(notice.title, language).toContain("1.9.9");
      expect(notice.body, language).toContain("2.0.0-beta.1");
      if (language !== "en") expect(notice.title, language).not.toContain("went back");
    }
  });
});

describe("the third failed start of a version with a kept one", () => {
  it("goes back instead of keeping the app off", async () => {
    const bridge = fakeBridge({ from: "1.1.0", to: "1.0.0" });
    await failedStart(bridge);
    await failedStart(bridge);
    expect(bridge.calls.some((c) => c.method === "app.go_back")).toBe(false);
    const { notices, unmount } = await failedStart(bridge, "ko");
    expect(unmount).toHaveBeenCalledWith(APP);
    expect(bridge.calls.filter((c) => c.method === "app.go_back")).toHaveLength(1);
    expect(notices.map((n) => n.title)).toEqual(["Clock: 1.0.0 버전으로 되돌렸어요"]);
    // Nothing stays quarantined: the version it held off is gone.
    expect(bridge.store.get(QUARANTINED_KEY)).toEqual([]);
  });

  it("keeps the quarantine notice as it was when no version is kept", async () => {
    const bridge = fakeBridge(new Error("no earlier version of market.clock is kept"));
    await failedStart(bridge);
    await failedStart(bridge);
    const { notices, unmount } = await failedStart(bridge);
    expect(unmount).toHaveBeenCalledWith(APP);
    expect(notices).toHaveLength(1);
    expect(notices[0]?.title).toBe("Clock is off: it failed to start three times");
    expect(notices[0]?.actions).toEqual([
      { label: "Turn on again", command: "desk.apps.turn-on-again", args: { app: APP } },
    ]);
    expect(bridge.store.get(QUARANTINED_KEY)).toEqual([
      expect.objectContaining({ id: APP, version: "1.1.0" }),
    ]);
  });
});
