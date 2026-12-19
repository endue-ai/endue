// Acceptance tests of #1262 (VC-04): Eris's HUD over other apps through the shell. What it shows
// and putting it back at the top go as the shell's `eris_hud`; what the person did on it comes back
// as the shell's event; the numbered list hands-free use offers (voice.list) reaches the runtime.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { type BridgeAdapter, BridgeClient, browserStub } from "@endue-ai/bridge";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { shellBridge } from "./shell-bridge";
import { HUD_EVENT, hudHost } from "./shell-hud";

const native = vi.hoisted(() => ({ invoke: vi.fn(), listen: vi.fn() }));
vi.mock("./host", () => native);

const SHELL = join(import.meta.dirname, "../shell/src");
const EVENT = readFileSync(join(SHELL, "eris_hud.rs"), "utf8").match(
  /pub const EVENT: &str = "([^"]+)";/,
)?.[1];

let heard: ((event: { payload: unknown }) => void) | undefined;
const off = vi.fn();

beforeEach(() => {
  vi.resetAllMocks();
  heard = undefined;
  native.listen.mockImplementation(async (event: string, handler: typeof heard) => {
    if (event === HUD_EVENT) heard = handler;
    return off;
  });
  native.invoke.mockResolvedValue(null);
});

describe("hudHost", () => {
  it("listens to the event the shell sends", () => {
    expect(EVENT).toBe(HUD_EVENT);
  });

  it("shows, hides and puts the HUD back at the top through eris_hud", () => {
    const hud = hudHost();
    const view = {
      ring: "listening" as const,
      heard: "screenshot",
      line: "",
      follow: 0,
      choices: [],
      lang: "en",
    };
    hud.show(view);
    hud.show(null);
    hud.reset();
    expect(native.invoke.mock.calls).toEqual([
      ["eris_hud", { view }],
      ["eris_hud", { view: null }],
      ["eris_hud", { reset: true }],
    ]);
  });

  it("a shell that refuses is no error", async () => {
    native.invoke.mockRejectedValue(new Error("no shell"));
    const hud = hudHost();
    expect(() => hud.show(null)).not.toThrow();
    await Promise.resolve();
  });

  it("hands over the person's picks, closes and clears, and nothing else", async () => {
    const acts: unknown[] = [];
    const stop = hudHost().acts((act) => acts.push(act));
    await vi.waitFor(() => expect(heard).toBeDefined());
    heard?.({ payload: { act: "pick", n: 2 } });
    heard?.({ payload: { act: "close" } });
    heard?.({ payload: { act: "unmark" } });
    heard?.({ payload: { act: "pick", n: "2" } });
    heard?.({ payload: { act: "other" } });
    heard?.({ payload: null });
    expect(acts).toEqual([{ act: "pick", n: 2 }, { act: "close" }, { act: "unmark" }]);
    stop();
    expect(off).toHaveBeenCalled();
  });
});

describe("a press on Eris at rest (ADR 0832)", () => {
  it("hands over that the desk opened, with where she stood when the shell says it", async () => {
    const acts: unknown[] = [];
    hudHost().acts((act) => acts.push(act));
    await vi.waitFor(() => expect(heard).toBeDefined());
    heard?.({ payload: { act: "open", from: { x: 640.5, y: -12 } } });
    heard?.({ payload: { act: "open" } });
    heard?.({ payload: { act: "open", from: null } });
    heard?.({ payload: { act: "open", from: { x: "640", y: 2 } } });
    heard?.({ payload: { act: "open", from: { x: 1, y: Number.NaN } } });
    expect(acts).toEqual([
      { act: "open", from: { x: 640.5, y: -12 } },
      { act: "open" },
      { act: "open" },
      { act: "open" },
      { act: "open" },
    ]);
  });
});

describe("the numbered list of hands-free use", () => {
  it("voice.list reaches onList until it is let go", () => {
    const stub = browserStub({});
    const adapter: BridgeAdapter = {
      name: "test",
      call: (request, caller) => stub.call(request, caller),
      onEvent: (listener) => stub.onEvent(listener),
    };
    const bridge = shellBridge(new BridgeClient(adapter));
    const lists: string[][] = [];
    const stop = bridge.handsFree?.onList?.((items) => lists.push([...items]));
    stub.emit({ event: "voice.list", data: { items: ["Slack", "Stocks"] } });
    stop?.();
    stub.emit({ event: "voice.list", data: { items: ["late"] } });
    expect(lists).toEqual([["Slack", "Stocks"]]);
  });
});
