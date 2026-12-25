// Requests from away (ADR 0960): which held calls are theirs, also of a request she split or handed
// to an agent; what her island shows of one, each for its moment, over what it showed; and a
// question of theirs that nobody at the desk is asked until someone is there.
import type { PermApprovalData } from "@endue-ai/bridge";
import { describe, expect, it, vi } from "vitest";
import { ManualClock } from "../clock";
import { emptyState, Store } from "../shell/state";
import { type Ask, Asks } from "./asks";
import type { Helper } from "./delegation";
import { doingOf, doingWords } from "./doing-words";
import { ARRIVED_MS, Far, type FarView, farFor } from "./far";
import { Hud, type HudAct, type HudView } from "./hud";
import type { ErisTask } from "./tasks";

const task = (key: number, more: Partial<ErisTask> = {}): ErisTask => ({
  key,
  n: key,
  line: "일",
  spoken: false,
  state: "running",
  startedAt: 0,
  calls: 0,
  ...more,
});
const call = (more: Partial<PermApprovalData>) =>
  ({ caller: "agent:eris", ...more }) as PermApprovalData;

describe("whose held call it is", () => {
  it("hers in the turn of a request from away, of its parts, and of an agent she handed it to", () => {
    const far = new Far();
    far.begin(1);
    const s = {
      erisTasks: [
        task(1, { turnId: "t1", batches: ["b1"] }),
        task(2, { turnId: "t2", part: { of: 1, i: 1 }, splitBy: 1 }),
        task(3, { turnId: "t3" }),
        // It follows the request in its line, but was asked at the desk.
        task(4, { turnId: "t4", follows: 1 }),
      ],
      helpers: [
        { agent: "codex", batch: "b1" },
        { agent: "claude", batch: "b2" },
      ] as Helper[],
    };
    const holds = (more: Partial<PermApprovalData>) => far.holds(call(more), s);
    expect(holds({ turn: "t1" })).toBe(true);
    expect(holds({ task: "t2" })).toBe(true);
    expect(holds({ turn: "t3" })).toBe(false);
    expect(holds({ turn: "t4" })).toBe(false);
    expect(holds({})).toBe(false);
    expect(holds({ caller: "agent:codex" })).toBe(true);
    expect(holds({ caller: "agent:claude" })).toBe(false);
    expect(new Far().holds(call({ turn: "t1" }), s)).toBe(false);
  });

  it("each desk keeps its own", () => {
    const store = new Store(emptyState("ko"));
    expect(farFor(store)).toBe(farFor(store));
    expect(farFor(new Store(emptyState("ko")))).not.toBe(farFor(store));
  });
});

describe("what her island shows of it", () => {
  const island = (allowed = true) => {
    const clock = new ManualClock();
    const far = new Far();
    const shown: (HudView | null)[] = [];
    const desk: (HudView | null)[] = [];
    let asks = true;
    let act: (act: HudAct) => void = () => {};
    const hud = new Hud({
      host: {
        show: (view: HudView | null) => void shown.push(view),
        acts: (listener: (act: HudAct) => void) => {
          act = listener;
          return () => {};
        },
      },
      on: () => false,
      allowed: () => allowed,
      lang: () => "ko",
      clock,
      far,
      island: {
        on: () => allowed,
        now: () => ({
          standing: { ring: "working", who: [], going: 0, total: 0, done: 0, waiting: 1 },
          line: "일하는 중",
        }),
      },
      desk: (view) => void desk.push(view),
      asking: () => (asks ? { answers: { id: "a", no: "아니요" }, line: "다른 질문" } : undefined),
    });
    far.watch(() => hud.refresh());
    hud.refresh();
    const ask = (on: boolean) => {
      asks = on;
    };
    return { far, clock, shown, desk, ask, now: () => shown.at(-1), press: (a: HudAct) => act(a) };
  };

  it("shows alone for its moment, then goes back to what she does", () => {
    const i = island();
    const arrived = { ring: "working", state: "메신저에서 온 부탁", line: "a\nb" } as const;
    i.far.show(arrived, ARRIVED_MS, i.clock);
    expect(i.now()).toMatchObject({ ...arrived, line: "a", side: { waiting: 1 } });
    expect(i.now()?.answers).toBeUndefined();
    expect(i.now()?.rest).toBeUndefined();
    i.clock.advance(ARRIVED_MS);
    expect(i.now()).toMatchObject({ rest: true });
  });

  it("the newest shows, for its own time; closing the island ends it", () => {
    const i = island();
    i.far.show({ ring: "working", line: "하나" }, 1000, i.clock);
    i.clock.advance(900);
    i.far.show({ ring: "done", line: "둘" }, 1000, i.clock);
    i.clock.advance(900);
    expect(i.now()).toMatchObject({ ring: "done", line: "둘" });
    i.press({ act: "close" });
    expect(i.now()).toMatchObject({ rest: true });
    const told = i.shown.length;
    i.clock.advance(5000);
    expect(i.shown).toHaveLength(told);
  });

  it("gives way to a question where the person is at the desk, whose seat says it too", () => {
    const i = island();
    const lines = [{ text: "화는 안 되고, 수 · 목 7시가 좋아요", who: "지민의 Eris" }];
    const passed = { ring: "working", state: "맞추는 중", line: "", subtitles: { app: "", lines } };
    i.far.show({ ...passed, desk: true } as FarView, 1000, i.clock);
    expect(i.now()).toMatchObject({ answers: { id: "a" }, line: "다른 질문" });
    expect(i.desk.at(-1)).toMatchObject(passed);
    expect(i.desk.at(-1)).not.toHaveProperty("desk");
    i.ask(false);
    i.far.show({ ...passed, desk: true } as FarView, 1000, i.clock);
    expect(i.now()).toMatchObject(passed);
    // What came from away is nothing to the seat.
    i.far.show(passed as FarView, 1000, i.clock);
    expect(i.desk.at(-1)).toBeNull();
  });

  it("stays away where the person turned her island off", () => {
    const i = island(false);
    i.far.show({ ring: "done", line: "둘" }, 1000, i.clock);
    expect(i.now() ?? null).toBeNull();
  });
});

describe("its question", () => {
  const ask = (id: string, more: Partial<Ask> = {}): Ask => ({
    id,
    kind: "approval",
    line: id,
    tier: 2,
    ...more,
  });

  it("is not the next to ask at the desk until the person is back at it", () => {
    const asks = new Asks();
    const changed = vi.fn();
    asks.add(ask("far", { urgent: true, far: { data: call({}), sends: true } }));
    asks.add(ask("here"));
    asks.onChange(changed);
    expect(asks.next(0)?.id).toBe("here");
    asks.home();
    expect(asks.next(0)?.id).toBe("far");
    expect(asks.list().some((a) => a.far)).toBe(false);
    asks.home();
    expect(changed).toHaveBeenCalledOnce();
  });
});

describe("what she does, in words", () => {
  const working = [{ key: "k", kind: "app", name: "Mail", state: "working", calls: 1 }] as const;
  const done = [{ ...working[0], state: "done" }] as const;
  const of = (command: string | undefined, steps: readonly unknown[] = working) =>
    doingOf({ command, steps } as never);

  it("names the calls that have words, while they run and while she reads what came", () => {
    expect(of("desk.apple-mail.find")).toBe("mailFind");
    expect(of("desk.apple-mail.find", done)).toBe("mailFind");
    // The files are there: what comes next is the message they go with.
    expect(of("desk.apple-mail.save-files")).toBe("mailFind");
    expect(of("desk.apple-mail.save-files", done)).toBe("mailWrite");
    // Sent, or taken back: she is not sending any more.
    expect(of("desk.apple-mail.send")).toBe("mailSend");
    expect(of("desk.apple-mail.send", done)).toBeUndefined();
    expect(of("endue.computer.click")).toBeUndefined();
    expect(of(undefined)).toBeUndefined();
    expect(doingWords("ko", { command: "desk.apple-mail.send", steps: [...working] })).toBe(
      "보내는 중",
    );
  });
});
