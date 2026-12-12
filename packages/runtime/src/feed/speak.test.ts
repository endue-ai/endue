// @vitest-environment jsdom
// Eris tells what matters before she is asked, when the moment allows it (ADR 0625, #1273).
import type { AttentionSignal, AttentionState, MessageItem } from "@endue-ai/bridge";
import { afterEach, describe, expect, it, vi } from "vitest";
import { dayOf } from "../eris/manner";
import { answerOffer } from "../eris/offer";
import { loadMetrics, saveMetrics } from "../metrics/count";
import { localDay, METRICS_KEY, type TallyState } from "../metrics/tally";
import { COUNTS_KEY } from "./counts";
import { feedEntry } from "./entry";
import { desk, notice, ROOM, standup, T0 } from "./fixtures";
import { FEED_KEY } from "./settings";
import { GAP_MS } from "./speak";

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

  it("counts what she tells, and the yes and no it gets (ADR 0666)", async () => {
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

const mail = (id: string, from: string, title: string): MessageItem => ({
  id,
  source: { connector: "desk.mail", instance: "default" },
  kind: "message",
  title,
  updatedAt: "2026-12-14T00:40:00Z",
  from: { name: from, email: `${from.toLowerCase()}@example.com` },
  receivedAt: "2026-12-14T00:40:00Z",
  unread: true,
  raw: { flagged: true },
});

const OPEN: AttentionState = {
  active: [],
  unknown: [],
  voice: true,
  hud: true,
  listen: true,
  since: "",
};
const room = (...active: AttentionSignal[]): AttentionState => ({
  ...OPEN,
  active,
  voice: active.length === 0,
});

describe("what she says first stays private on speakers (ADR 0629)", () => {
  it("on speakers she says a neutral line and shows the content", async () => {
    const d = desk({}, [standup]);
    await d.settle();
    await d.settle();
    expect(d.said).toEqual(["10분 뒤에 ‘Standup’ 일정이 있어요. 회의 링크 열까요?"]);
    expect(d.aloud).toHaveBeenLastCalledWith("10분 뒤에 일정이 있어요. 회의 링크 열까요?", "ko");
    d.later(GAP_MS);
    d.messages.push(mail("m-1", "Mira", "계약서 검토"));
    await d.look();
    expect(d.said.at(-1)).toBe("Mira님에게서 중요한 메일이 왔어요: ‘계약서 검토’. 열어볼까요?");
    expect(d.aloud).toHaveBeenLastCalledWith("중요한 메일이 한 통 왔어요. 열어볼까요?", "ko");
    d.later(GAP_MS);
    d.push(notice("Mira가 승인을 기다려요"));
    await d.settle();
    expect(d.aloud).toHaveBeenLastCalledWith("Fleet에서 알림이 왔어요. Fleet 열어볼까요?", "ko");
    d.later(GAP_MS);
    d.system({ volume: 1, muted: false, appearance: "dark", power: { battery: true, charge: 15 } });
    await d.look();
    expect(d.aloud).toHaveBeenLastCalledWith("배터리가 15% 남았어요.", "ko");
    d.off();
  });

  it("with headphones, or when Settings allows it, she says it in full", async () => {
    const ears = desk({}, [standup]);
    ears.attention.take({ ...OPEN, output: "headphones" } as AttentionState);
    await ears.settle();
    await ears.settle();
    expect(ears.aloud).toHaveBeenLastCalledWith(ears.said[0], "ko");
    ears.off();
    const allowed = desk({ "desk.eris.feed.content-on-speakers": true }, [standup]);
    await allowed.settle();
    await allowed.settle();
    expect(allowed.aloud).toHaveBeenLastCalledWith(allowed.said[0], "ko");
    allowed.off();
  });

  it("in a meeting, while sharing or presenting she waits, and says it when the room allows", async () => {
    for (const signal of [
      "meeting",
      "sharing",
      "presenting",
      "speaking",
      "typing",
      "focus",
    ] as const) {
      const d = desk();
      d.attention.take(room(signal));
      await d.settle();
      d.push(notice("Mira가 승인을 기다려요"));
      await d.settle();
      expect(d.said, signal).toEqual([]);
      d.attention.take(OPEN);
      expect(d.said, signal).toHaveLength(1);
      d.off();
    }
    const urgent = desk();
    urgent.attention.take(room("meeting"));
    await urgent.settle();
    urgent.push(notice("Fleet 작업이 멈췄어요", { level: "error" }));
    await urgent.settle();
    expect(urgent.said).toEqual(["Fleet 작업이 멈췄어요. Fleet 열어볼까요?"]);
    expect(urgent.aloud).not.toHaveBeenCalled();
    urgent.off();
  });

  it("'이런 건 말하지 마' right after an item quiets its kind, and she says so", async () => {
    const d = desk();
    await d.settle();
    d.messages.push(mail("m-1", "Mira", "계약서 검토"));
    await d.look();
    expect(d.said).toHaveLength(1);
    expect(await answerOffer(d.ctx, "이런 건 말하지 마")).toBe(
      "알겠어요. 이제 중요한 메일은 먼저 말하지 않을게요. 설정에서 되돌릴 수 있어요.",
    );
    expect(d.value("desk.eris.feed.quiet")).toEqual(["mail"]);
    d.later(GAP_MS);
    d.messages.push(mail("m-2", "Jun", "오늘 회의"));
    await d.look();
    expect(d.said).toHaveLength(1);
    d.off();

    const s = desk();
    await s.settle();
    s.system({ volume: 1, muted: false, appearance: "dark", power: { battery: true, charge: 15 } });
    await s.look();
    expect(await answerOffer(s.ctx, "don't tell me about these")).toContain("배터리");
    expect(s.value("desk.eris.feed.quiet")).toEqual(["system:battery"]);
    s.later(GAP_MS);
    s.system({
      volume: 1,
      muted: false,
      appearance: "dark",
      power: { battery: true, charge: 15 },
      disk: { free: 8e9, total: 100e9 },
    });
    await s.look();
    expect(s.said.at(-1)).toBe("디스크 여유 공간이 8.0 GB밖에 안 남았어요.");
    s.off();
  });

  it("the feed counts what came of its items", async () => {
    const d = desk({}, [standup]);
    await d.settle();
    await d.settle();
    await answerOffer(d.ctx, "응");
    d.later(GAP_MS);
    d.push(notice("Mira가 승인을 기다려요"));
    await d.settle();
    await answerOffer(d.ctx, "아니");
    d.later(GAP_MS);
    d.messages.push(mail("m-1", "Mira", "계약서 검토"));
    await d.look();
    await answerOffer(d.ctx, "이런 건 말하지 마");
    d.store.set(
      (st) =>
        ({
          modes: st.modes.map((m) => ({
            ...m,
            eris: { ...m.eris, manner: { ...m.eris?.manner, voice: false } },
          })),
        }) as never,
    );
    d.later(GAP_MS);
    d.system({ volume: 1, muted: false, appearance: "dark", power: { battery: true, charge: 15 } });
    await d.look();
    d.off();
    await d.settle();
    const kept = d.kept.get(COUNTS_KEY) as { days: Record<string, unknown> };
    expect(kept.days[dayOf(T0)]).toEqual({
      calendar: { said: 1, taken: 1 },
      fleet: { said: 1, dismissed: 1 },
      mail: { said: 1, quieted: 1 },
      system: { shown: 1 },
    });
  });
});
