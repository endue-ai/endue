// @vitest-environment jsdom
// desk.eris.phone-order (ADR 0954): the person pays on the mirrored iPhone, Eris says it is ordered,
// its arrival counts down on her island, and five minutes before she tells of it.
import type { BridgeEvent } from "@endue-ai/bridge";
import { describe, expect, it } from "vitest";
import type { CommandSpec } from "../commands";
import { baseMode } from "../modes/profiles";
import type { ModeEris } from "../modes/types";
import { hubFor } from "../promise/hub";
import { mountPromises } from "../promise/mount";
import type { ShellCtx } from "../shell/context";
import { emptyState, Store } from "../shell/state";
import { mountIphone, ORDER } from "./mount";

const T0 = Date.parse("2026-12-24T05:00:00Z");
const MIN = 60_000;

async function desk(lang: "ko" | "en" | "fr" = "ko") {
  const store = new Store(emptyState(lang));
  const manner = { interrupt: "attention-only", voice: true, greeting: "" };
  const scope = { folders: [], calendar: false, mail: false, mic: "off" };
  store.set({ modes: [baseMode({ eris: { scope, manner } as ModeEris })], modeId: "base" });
  let wall = T0;
  let texts: string[] = ["장바구니", "35분 후 도착 예정", "결제하기"];
  let open = true;
  const said: string[] = [];
  const reads: unknown[] = [];
  const defined = new Map<string, CommandSpec>();
  const events: ((event: BridgeEvent) => void)[] = [];
  let look = () => {};
  let next: (() => void) | undefined;
  const ctx = {
    store,
    wall: () => wall,
    eris: { say: (text: string) => said.push(text), setState: () => {} },
    bridge: { storage: { get: async () => undefined, set: async () => {} } },
    runtime: {
      settings: { get: (_key: string, fallback?: unknown) => fallback, onChange: () => () => {} },
      commands: {
        define: (id: string, spec: CommandSpec) => {
          defined.set(id, spec);
          return () => defined.delete(id);
        },
        has: () => false,
        run: async () => ({}),
      },
    },
  } as unknown as ShellCtx;
  const bounds = { x: 0, y: 0, width: 320, height: 700 };
  const small = { x: 0, y: 0, width: 40, height: 40 };
  const core = {
    onEvent: (listener: (event: BridgeEvent) => void) => {
      events.push(listener);
      return () => events.splice(events.indexOf(listener), 1);
    },
    call: async (method: string, params: unknown) => {
      if (method === "computer.apps.list")
        return { apps: open ? [{ pid: 77, bundleId: "com.apple.ScreenContinuity" }] : [] };
      if (method === "computer.windows")
        return {
          windows: [
            { id: 4, pid: 77, bounds: small },
            { id: 5, pid: 77, bounds },
          ],
        };
      if (method !== "computer.screen.text") return {};
      reads.push(params);
      const frame = (i: number) => ({ x: 0, y: i * 40, width: 100, height: 18 });
      return { lines: texts.map((text, i) => ({ text, frame: frame(i) })) };
    },
  } as never;
  const speak = () => null;
  const off = [
    mountPromises(ctx, core, {
      every: (_ms, run) => {
        look = run;
        return () => {};
      },
      speak,
      chime: () => {},
    }),
    mountIphone(ctx, core, {
      later: (_ms, run) => {
        next = run;
        return () => {
          next = undefined;
        };
      },
      speak,
    }),
  ];
  const settle = () => new Promise((done) => setTimeout(done, 0));
  await settle();
  return {
    said,
    reads,
    defined,
    hub: hubFor(store),
    order: async (args: unknown) => {
      const answer = await defined.get(ORDER)?.run(args, undefined as never);
      await settle();
      return answer;
    },
    /** The phone shows `lines` at her next look. */
    shows: async (...lines: string[]) => {
      texts = lines;
      wall += 1000;
      next?.();
      await settle();
    },
    close: () => {
      open = false;
    },
    pass: async (ms: number) => {
      wall += ms;
      look();
      await settle();
    },
    stopped: () => {
      for (const listener of [...events])
        listener({ event: "computer.activity", data: { state: "stopped" } } as never);
    },
    following: () => next !== undefined,
    unmount: () => {
      for (const stop of off) stop();
    },
  };
}

describe("an order on the iPhone", () => {
  it("is told of once it is paid for, counted down, and told of before it arrives", async () => {
    const d = await desk();
    expect(await d.order({ about: "김치찌개" })).toEqual({ following: true });
    expect(d.reads[0]).toMatchObject({ target: { window: 5 } });
    expect(d.hub.theirs).toBe(true);
    await d.shows("내 iPhone에서 얼굴 인식");
    expect(d.said).toEqual([]);
    await d.shows("결제 완료");
    expect(d.said).toEqual(["주문됐어요. 도착하기 5분 전에 알려 드릴게요."]);
    expect(d.following()).toBe(false);
    expect(d.hub.theirs).toBe(false);
    expect(d.hub.card(T0)).toMatchObject({ line: d.said[0], done: true });
    await d.pass(1000);
    const [row] = d.hub.timers();
    expect(row).toMatchObject({ label: "김치찌개 도착", length: 35 * MIN });

    await d.pass(30 * MIN);
    expect(d.said.at(-1)).toBe("김치찌개 도착까지 5분 남았어요.");
    // It counts on to its arrival, and goes without another word.
    expect(d.hub.timers()).toHaveLength(1);
    await d.pass(6 * MIN);
    expect(d.hub.timers()).toEqual([]);
    expect(d.said).toHaveLength(2);
  });

  it("says it should be here when the computer slept past its arrival", async () => {
    const d = await desk();
    await d.order({ about: "김치찌개" });
    await d.shows("결제 완료");
    await d.pass(50 * MIN);
    expect(d.said.at(-1)).toBe("김치찌개 도착할 시간이에요.");
    await d.pass(1000);
    expect(d.hub.timers()).toEqual([]);
  });

  it("promises nothing about a time the phone never said, nor before one that is near", async () => {
    const d = await desk("en");
    await d.order({ about: "taxi" });
    await d.shows("Cart", "Arriving in 4 min");
    await d.shows("Order placed");
    expect(d.said).toEqual(["It's ordered. It arrives in 4 minutes."]);
    expect(await d.order({ about: "  " })).toEqual({ following: false });
    expect(await d.order(undefined)).toEqual({ following: false });
  });

  it("follows the newest order alone, and none once she is stopped", async () => {
    const d = await desk();
    await d.order({ about: "김치찌개" });
    await d.order({ about: "치킨" });
    await d.shows("주문 완료");
    await d.pass(1000);
    expect(d.hub.timers().map((t) => t.label)).toEqual(["치킨 도착"]);
    await d.order({ about: "피자" });
    d.stopped();
    expect(d.following()).toBe(false);
    expect(d.hub.theirs).toBe(false);
    await d.order({ about: "피자" });
    d.unmount();
    expect(d.following()).toBe(false);
    expect(d.defined.has(ORDER)).toBe(false);
  });
});
