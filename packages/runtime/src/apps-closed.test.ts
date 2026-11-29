// An app whose last window closed is closed for the session, not gone (#565): the commands its
// manifest declares stay in the core's registry, so the palette lists them and their keys still
// work, and running one opens the app's window again. Turning it off takes them away.
import { type AppInfo, BridgeClient, type BridgeEvent, browserStub } from "@endue-ai/bridge";
import { describe, expect, it, vi } from "vitest";
import { AppHost } from "./apps";

const NOTES: AppInfo = {
  id: "test.notes",
  status: "ready",
  enabled: true,
  builtIn: false,
  revision: 1,
  manifest: {
    id: "test.notes",
    version: "0.1.0",
    kind: "ui",
    entry: "ui/index.html",
    surfaces: [{ id: "main", title: "Notes", placement: "center" }],
    contributes: { commands: [{ id: "test.notes.open", title: "Open" }] },
  },
} as AppInfo;

function invoked(invocationId: string): BridgeEvent {
  const data = { invocationId, id: "test.notes.open", caller: "desk" };
  return { event: "cmd.invoked", data } as unknown as BridgeEvent;
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

async function host() {
  const stub = browserStub({
    "app.list": () => ({ apps: [NOTES] }),
    "cmd.register": () => ({}),
    "cmd.unregister": () => ({}),
    "cmd.answer": () => ({}),
  });
  let receive = (_event: MessageEvent) => {};
  const win = {
    addEventListener: (_type: string, listener: typeof receive) => {
      receive = listener;
    },
    removeEventListener() {},
  } as unknown as Window;
  const frame = { postMessage: vi.fn() } as unknown as Window & {
    postMessage: ReturnType<typeof vi.fn>;
  };
  const open = vi.fn();
  const show = vi.fn();
  const apps = new AppHost(
    {
      bridge: new BridgeClient(stub),
      win,
      open,
      close() {},
      reload() {},
      frame: () => frame,
      show,
    },
    { url: () => "about:blank" },
  );
  await apps.start();
  const message = (data: unknown) => receive({ source: frame, data } as unknown as MessageEvent);
  const hello = () => message({ type: "desk:hello" });
  const calls = (method: string) =>
    stub.log
      .filter((l) => l.request.method === method)
      .map((l) => ({ caller: l.caller, params: l.request.params as Record<string, unknown> }));
  const delivered = () =>
    frame.postMessage.mock.calls
      .map(([m]) => (m as { event?: BridgeEvent }).event)
      .flatMap((event) => (event?.event === "cmd.invoked" ? [event.data.invocationId] : []));
  return { stub, apps, open, show, hello, message, calls, delivered };
}

describe("an app whose last window closed (#565)", () => {
  it("keeps the commands its manifest declares", async () => {
    const { apps, hello, calls } = await host();
    hello();
    await settle();
    apps.unmount(NOTES.id);
    await settle();
    expect(calls("cmd.unregister")).toEqual([]);
    apps.stop();
  });

  it("opens its window when one of them runs, and the invocation reaches the new page", async () => {
    const { stub, apps, open, show, hello, calls, delivered } = await host();
    hello();
    await settle();
    apps.unmount(NOTES.id);
    stub.emit(invoked("i-1"));
    await settle();
    expect(open).toHaveBeenCalledTimes(2);
    expect(show).toHaveBeenCalledWith(NOTES.id, true);
    expect(apps.mounted()).toEqual([NOTES.id]);
    expect(delivered()).toEqual([]);
    hello();
    expect(delivered()).toEqual(["i-1"]);
    expect(calls("cmd.answer")).toEqual([]);
    apps.stop();
  });

  it("takes back a command its page registered itself", async () => {
    const { apps, hello, message, calls } = await host();
    hello();
    const request = {
      id: "r-1",
      method: "cmd.register",
      params: { id: "test.notes.later", title: "Later" },
    };
    message({ type: "desk:calls", calls: [request] });
    await settle();
    apps.unmount(NOTES.id);
    await settle();
    expect(calls("cmd.unregister")).toEqual([
      { caller: NOTES.id, params: { id: "test.notes.later" } },
    ]);
    apps.stop();
  });

  it("takes them all away when it is turned off afterwards", async () => {
    const { stub, apps, hello, calls } = await host();
    hello();
    await settle();
    apps.unmount(NOTES.id);
    stub.emit({
      event: "app.changed",
      data: { app: NOTES.id, change: "disabled", revision: 1 },
    } as unknown as BridgeEvent);
    await settle();
    expect(calls("cmd.unregister")).toEqual([
      { caller: NOTES.id, params: { id: "test.notes.open" } },
    ]);
    apps.stop();
  });
});
