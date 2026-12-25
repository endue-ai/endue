// Acceptance tests of #1262 (VC-04): Eris's HUD over other apps through the shell. What it shows
// and putting it back at the top go as the shell's `eris_hud`; what the person did on it comes back
// as the shell's event; the numbered list hands-free use offers (voice.list) reaches the runtime.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { type BridgeAdapter, BridgeClient, browserStub } from "@endue-ai/bridge";
import type { HudAct } from "@endue-ai/runtime";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { shellBridge } from "./shell-bridge";
import { HUD_EVENT, hudHost } from "./shell-hud";

const native = vi.hoisted(() => ({ invoke: vi.fn(), listen: vi.fn() }));
vi.mock("./host", () => native);

const SHELL_HUD = readFileSync(join(import.meta.dirname, "../shell/src/eris_hud.rs"), "utf8");
const EVENT = SHELL_HUD.match(/pub const EVENT: &str = "([^"]+)";/)?.[1];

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

  it("shows and hides the HUD through eris_hud", () => {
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
    expect(native.invoke.mock.calls).toEqual([
      ["eris_hud", { view }],
      ["eris_hud", { view: null }],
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

describe("a line typed on the island, and Listening", () => {
  it("hands over the line and the turn of Listening, and no line that says nothing", async () => {
    const acts: unknown[] = [];
    hudHost().acts((act) => acts.push(act));
    await vi.waitFor(() => expect(heard).toBeDefined());
    heard?.({ payload: { act: "say", text: "안녕? 3개 에이전트에게 인사해줘" } });
    heard?.({ payload: { act: "listen" } });
    for (const text of [undefined, "", "  \n", 7, ["hi"]])
      heard?.({ payload: { act: "say", text } });
    expect(acts).toEqual([
      { act: "say", text: "안녕? 3개 에이전트에게 인사해줘" },
      { act: "listen" },
    ]);
  });
});

describe("every act the shell sends", () => {
  /** What the shell sends for each act the runtime knows, as `eris_hud.rs` writes it. */
  const SENT: Record<HudAct["act"], HudAct> = {
    pick: { act: "pick", n: 1 },
    close: { act: "close" },
    unmark: { act: "unmark" },
    say: { act: "say", text: "안녕" },
    listen: { act: "listen" },
    type: { act: "type" },
    open: { act: "open", from: { x: 1, y: 2 } },
    answer: { act: "answer", id: "approval:a-1", yes: true },
  };

  it("reaches the runtime: none is dropped on the way", async () => {
    const acts: unknown[] = [];
    hudHost().acts((act) => acts.push(act));
    await vi.waitFor(() => expect(heard).toBeDefined());
    const named = [...SHELL_HUD.matchAll(/"act": "([a-z]+)"/g)].map(([, act]) => act as string);
    expect(new Set(named)).toEqual(new Set(Object.keys(SENT)));
    for (const act of Object.values(SENT)) heard?.({ payload: act });
    expect(acts).toEqual(Object.values(SENT));
  });
});

describe("her question answered by a press on the island (ADR 0920)", () => {
  it("hands over which question, allowed or not, and nothing for a press that says neither", async () => {
    const acts: unknown[] = [];
    hudHost().acts((act) => acts.push(act));
    await vi.waitFor(() => expect(heard).toBeDefined());
    heard?.({ payload: { act: "answer", id: "approval:a-7f", yes: true } });
    heard?.({ payload: { act: "answer", id: "approval:a-7f", yes: false } });
    heard?.({ payload: { act: "answer", id: "approval:a-7f" } });
    heard?.({ payload: { act: "answer", id: "approval:a-7f", yes: "true" } });
    for (const id of [undefined, "", 7, null])
      heard?.({ payload: { act: "answer", id, yes: true } });
    expect(acts).toEqual([
      { act: "answer", id: "approval:a-7f", yes: true },
      { act: "answer", id: "approval:a-7f", yes: false },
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
