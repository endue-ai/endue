// #2047, ADR 0963: the app host hands on the apps app.list answers as missing with the apps it
// lists, at start and after every app.changed, so the hub knows what to keep for them.
import { type AppInfo, BridgeClient, type BridgeEvent, browserStub } from "@endue-ai/bridge";
import { describe, expect, it, vi } from "vitest";
import { AppHost } from "./apps";

const NOTES = { id: "test.notes", status: "ready", enabled: true, revision: 1 } as AppInfo;
const SHEETS = { id: "test.sheets", since: "2027-01-01T00:00:00Z" };

describe("AppHost hands on app.list's missing apps", () => {
  it("at start and after an app.changed, and none when app.list names none", async () => {
    let missing: (typeof SHEETS)[] | undefined = [SHEETS];
    let send = (_event: BridgeEvent) => {};
    const stub = browserStub({
      "app.list": () => ({ apps: [NOTES], ...(missing ? { missing } : {}) }),
    });
    const bridge = new BridgeClient(stub);
    vi.spyOn(bridge, "onEvent").mockImplementation((listener) => {
      send = listener;
      return () => {};
    });
    const listed = vi.fn();
    const win = { addEventListener() {}, removeEventListener() {} } as unknown as Window;
    const host = new AppHost(
      { bridge, win, open() {}, close() {}, reload() {}, frame: () => null, show() {}, listed },
      { url: () => "about:blank" },
    );
    await host.start();
    expect(listed).toHaveBeenLastCalledWith([NOTES], [SHEETS]);
    missing = undefined;
    send({
      event: "app.changed",
      data: { app: "test.sheets", change: "removed", revision: 1 },
    } as BridgeEvent);
    await vi.waitFor(() => expect(listed).toHaveBeenLastCalledWith([NOTES], []));
  });
});
