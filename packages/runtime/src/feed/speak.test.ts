// @vitest-environment jsdom
// Eris tells what matters before she is asked, when the moment allows it (ADR 0625, #1273).
import type { EventItem, MessageItem } from "@endue-ai/bridge";
import { afterEach, describe, expect, it, vi } from "vitest";
import { answerOffer } from "../eris/offer";
import { loadMetrics, saveMetrics } from "../metrics/count";
import { localDay, METRICS_KEY, type TallyState } from "../metrics/tally";
import { baseMode } from "../modes/profiles";
import type { ModeEris } from "../modes/types";
import type { Notice } from "../notify";
import type { ShellCtx } from "../shell/context";
import { emptyState, Store } from "../shell/state";
import { feedEntry } from "./entry";
import { FEED_KEY } from "./settings";
import { GAP_MS, mountFeed } from "./speak";

const T0 = Date.parse("2026-12-14T00:50:00Z");
const ROOM = "https://example.zoom.us/j/42";

const standup: EventItem = {
  id: "e-1",
  source: { connector: "desk.calendar", instance: "default" },
  kind: "event",
  title: "Standup",
  updatedAt: "2026-12-13T00:00:00Z",
  start: "2026-12-14T01:00:00Z",
  end: "2026-12-14T01:15:00Z",
  location: ROOM,
};

const notice = (title: string, over: Partial<Notice> = {}): Notice => ({
  id: `n-${title}`,
  caller: "desk.fleet",
  title,
  level: "info",
  at: 0,
  held: false,
  ...over,
});

function desk(settings: Record<string, unknown> = {}, events: EventItem[] = [], stored?: unknown) {
  const store = new Store(emptyState("ko"));
  const eris: ModeEris = {
    scope: { folders: [], calendar: false, mail: false, mic: "off" },
    manner: { interrupt: "attention-only", voice: true, greeting: "" },
  };
  store.set({ modes: [baseMode({ eris })], modeId: "base" });
  const values = new Map(Object.entries(settings));
  const changes = new Set<(keys: string[]) => void>();
  const kept = new Map<string, unknown>(stored ? [[FEED_KEY, stored]] : []);
  const pushed = new Set<(n: Notice) => void>();
  const looks: (() => void)[] = [];
  let wall = T0;
  const said: string[] = [];
  const messages: MessageItem[] = [];
  const ctx = {
    store,
    wall: () => wall,
    eris: { say: (text: string) => said.push(text), setState: () => {} },
    bridge: {
      storage: {
        get: async (key: string) => kept.get(key),
        set: async (key: string, value: unknown) => void kept.set(key, value),
      },
      perm: { request: vi.fn(async () => true) },
    },
    runtime: {
      settings: {
        get: (key: string, fallback?: unknown) => (values.has(key) ? values.get(key) : fallback),
        onChange: (listener: (keys: string[]) => void) => {
          changes.add(listener);
          return () => changes.delete(listener);
        },
      },
      commands: {
        define: vi.fn(() => () => {}),
        has: (id: string) => id === "endue.system.state",
        run: vi.fn(async () => ({
          volume: 1,
          muted: false,
          appearance: "dark",
          power: { battery: false },
        })),
      },
      notices: {
        onPushed: (listener: (n: Notice) => void) => {
          pushed.add(listener);
          return () => pushed.delete(listener);
        },
        activate: vi.fn(async () => {}),
      },
    },
  } as unknown as ShellCtx;
  const core = {
    call: vi.fn(
      async (
        method: string,
        params: { query?: { kinds?: string[] }; permission?: { kinds?: string[] } },
      ) => {
        if (method === "perm.request") return { granted: true };
        if (method !== "data.query") return {};
        const kind = params.query?.kinds?.[0];
        return { items: kind === "event" ? events : kind === "message" ? messages : [] };
      },
    ),
  };
  const aloud = vi.fn((_text: string, _lang: string) => null);
  const every = (_ms: number, look: () => void) => {
    looks.push(look);
    look();
    return () => {};
  };
  const off = mountFeed(ctx, core as never, { speak: aloud, every });
  const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
  return {
    store,
    ctx,
    said,
    aloud,
    core,
    kept,
    messages,
    off,
    settle,
    push: (n: Notice) => {
      for (const listener of pushed) listener(n);
    },
    /** Every source looks again, and what waits is considered. */
    look: async () => {
      for (const look of looks) look();
      await settle();
    },
    set: (key: string, value: unknown) => {
      values.set(key, value);
      for (const listener of changes) listener([key]);
    },
    later: (ms: number) => {
      wall += ms;
    },
  };
}

afterEach(() => {
  vi.useRealTimers();
});

describe("Eris speaks first from her feed", () => {
  it("says the top item in one line with its next step", async () => {
    const d = desk({}, [standup]);
    await d.settle();
    await d.settle();
    expect(d.said).toEqual(["10분 뒤에 ‘Standup’ 일정이 있어요. 회의 링크 열까요?"]);
    expect(d.aloud).toHaveBeenCalledOnce();
    // Looking again tells nothing twice.
    await d.look();
    expect(d.said).toHaveLength(1);
    d.off();
  });

  it("a yes runs the next step and a no dismisses it", async () => {
    const d = desk({}, [standup]);
    await d.settle();
    await d.settle();
    expect(await answerOffer(d.ctx, "응")).toBe("네, 할게요.");
    expect(d.core.call).toHaveBeenCalledWith("shell.open", {
      target: ROOM,
      scope: { permission: "shell:open", schemes: ["https"] },
    });
    d.later(GAP_MS);
    d.push(notice("Mira가 승인을 기다려요"));
    await d.settle();
    expect(d.said.at(-1)).toBe("Mira가 승인을 기다려요. Fleet 열어볼까요?");
    expect(await answerOffer(d.ctx, "아니")).toBe("알겠어요, 넘어갈게요.");
    d.later(GAP_MS);
    d.push(notice("Mira가 승인을 기다려요"));
    await d.look();
    expect(d.said).toHaveLength(2);
    expect(d.ctx.runtime.notices.activate).not.toHaveBeenCalled();
    d.off();
  });

  it("counts what she tells, and the yes and no it gets (ADR 0665)", async () => {
    const d = desk({}, [standup]);
    await d.settle();
    await d.settle();
    await answerOffer(d.ctx, "응");
    d.later(GAP_MS);
    d.push(notice("Mira가 승인을 기다려요"));
    await d.settle();
    await answerOffer(d.ctx, "아니");
    await loadMetrics(d.ctx);
    await saveMetrics(d.ctx);
    const kept = d.kept.get(METRICS_KEY) as TallyState;
    expect(kept.days[localDay(T0)]?.counts).toEqual({
      "feed.said": 2,
      "feed.taken": 1,
      "feed.dismissed": 1,
    });
    d.off();
  });

  it("a source hears that its item was told and that the person said no (ADR 0628)", async () => {
    const d = desk();
    await d.settle();
    await d.settle();
    const told = vi.fn();
    const no = vi.fn();
    feedEntry(d.store)?.take(
      {
        key: "habit:1",
        source: "habits",
        importance: "high",
        line: "평일 오전 9:00쯤이면 늘 이걸 하시네요: 메일 열기 및 창 정리.",
        step: { ask: "루틴으로 만들까요?", command: "desk.habits.make", args: { key: "habit:1" } },
        at: T0,
      },
      { told, no },
    );
    await d.settle();
    expect(d.said.at(-1)).toBe(
      "평일 오전 9:00쯤이면 늘 이걸 하시네요: 메일 열기 및 창 정리. 루틴으로 만들까요?",
    );
    expect(told).toHaveBeenCalledOnce();
    expect(await answerOffer(d.ctx, "아니")).toBe("알겠어요, 넘어갈게요.");
    expect(no).toHaveBeenCalledOnce();
    d.off();
    expect(feedEntry(d.store)).toBeUndefined();
  });

  it("what was held is said in one line at the next pause", async () => {
    const d = desk({ "desk.notify.dnd": true });
    await d.settle();
    d.push(notice("Mira가 승인을 기다려요"));
    d.push(notice("트래픽: 새 나라로 보냈어요", { caller: "endue.traffic", level: "warning" }));
    await d.settle();
    expect(d.said).toEqual([]);
    // She listens: still held when do-not-disturb ends, said once she is idle.
    d.store.set((s) => ({ eris: { ...s.eris, state: "listening" } }));
    d.set("desk.notify.dnd", false);
    expect(d.said).toEqual([]);
    d.store.set((s) => ({ eris: { ...s.eris, state: "idle" } }));
    expect(d.said).toHaveLength(1);
    expect(d.said[0]).toMatch(/1건이 더 있어요\. (Fleet|트래픽) 열어볼까요\?$/u);
    d.off();
  });

  it("a source switched off is not read", async () => {
    const d = desk({ "desk.eris.feed.calendar": false, "desk.eris.feed.fleet": false }, [standup]);
    await d.settle();
    await d.settle();
    const kinds = d.core.call.mock.calls.map(([, p]) => p.query?.kinds?.[0]);
    expect(kinds).not.toContain("event");
    const asked = d.core.call.mock.calls.filter(([method]) => method === "perm.request");
    expect(asked.map(([, p]) => p.permission?.kinds?.[0])).not.toContain("event");
    d.push(notice("Mira가 승인을 기다려요"));
    await d.settle();
    expect(d.said).toEqual([]);
    d.off();
  });

  it("past the daily limit she shows and does not speak", async () => {
    const d = desk({ "desk.eris.feed.daily-limit": 1 }, [standup]);
    await d.settle();
    await d.settle();
    expect(d.aloud).toHaveBeenCalledOnce();
    d.later(GAP_MS);
    d.push(notice("Mira가 승인을 기다려요"));
    await d.settle();
    expect(d.said).toHaveLength(2);
    expect(d.aloud).toHaveBeenCalledOnce();
    d.off();
  });

  it("stores the feed under eris-feed", async () => {
    const d = desk({}, [standup]);
    await d.settle();
    await d.settle();
    d.off();
    await d.settle();
    const kept = d.kept.get(FEED_KEY) as { items: { key: string }[]; spoken: number };
    expect(kept.items.map((i) => i.key)).toEqual([
      "calendar:desk.calendar/default/e-1@2026-12-14T01:00:00Z",
    ]);
    expect(kept.spoken).toBe(1);
    // A desk that starts again with it does not tell it twice.
    const again = desk({}, [standup], kept);
    await again.settle();
    await again.settle();
    expect(again.said).toEqual([]);
    again.off();
  });
});
