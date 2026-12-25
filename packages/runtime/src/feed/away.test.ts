// Back from away, Eris catches the person up in one line (ADR 0629, ADR 0631, #1350).
import type { AttentionSignal, AttentionState } from "@endue-ai/bridge";
import { describe, expect, it, vi } from "vitest";
import { dayOf } from "../eris/manner";
import { mountPhoneTell } from "../phone/tell";
import { COUNTS_KEY } from "./counts";
import { desk, notice, standup, T0 } from "./fixtures";
import { GAP_MS } from "./speak";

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
  listen: !active.includes("away"),
});

describe("while the person is away (ADR 0629)", () => {
  it("while the person is away she holds her lines, and back she says how many with the list on her HUD", async () => {
    const d = desk({}, [standup]);
    d.attention.take(room("away"));
    await d.settle();
    await d.settle();
    d.push(notice("이번 주 한도가 거의 찼어요"));
    await d.settle();
    expect(d.said).toEqual([]);
    expect(d.aloud).not.toHaveBeenCalled();

    d.attention.take(OPEN);
    expect(d.said).toEqual(["그동안 두 가지가 있었어요."]);
    expect(d.aloud).toHaveBeenLastCalledWith("그동안 두 가지가 있었어요.", "ko");
    expect(d.briefed).toHaveLength(1);
    expect(d.briefed[0]?.startsWith("그동안: ")).toBe(true);
    expect(d.briefed[0]).toContain("‘Standup’");
    expect(d.briefed[0]).toContain("이번 주 한도가 거의 찼어요");

    d.later(GAP_MS * 2);
    await d.look();
    expect(d.said).toHaveLength(1);
    d.off();
  });

  it("back with one line held, she says it as usual", async () => {
    const d = desk();
    d.attention.take(room("away"));
    await d.settle();
    d.push(notice("이번 주 한도가 거의 찼어요"));
    await d.settle();
    expect(d.said).toEqual([]);
    d.attention.take(OPEN);
    expect(d.said).toEqual(["이번 주 한도가 거의 찼어요. 사용량 열어볼까요?"]);
    expect(d.briefed).toEqual([]);
    d.off();
  });

  it("what she caught up on is counted", async () => {
    const d = desk({}, [standup]);
    d.attention.take(room("away"));
    await d.settle();
    await d.settle();
    d.push(notice("이번 주 한도가 거의 찼어요"));
    await d.settle();
    d.attention.take(OPEN);
    d.off();
    await d.settle();
    const kept = d.kept.get(COUNTS_KEY) as { days: Record<string, unknown> };
    expect(kept.days[dayOf(T0)]).toEqual({ calendar: { said: 1 }, usage: { said: 1 } });
  });

  it("while away an open phone page takes her lines, and the return does not repeat them (#1371)", async () => {
    const d = desk({}, [standup]);
    const phone = { call: vi.fn(async () => ({ delivered: 1 })) };
    const off = mountPhoneTell(phone as never, d.attention);
    d.attention.take(room("away"));
    await d.settle();
    await d.settle();
    d.push(notice("이번 주 한도가 거의 찼어요"));
    await d.settle();
    const told = phone.call.mock.calls.map(
      (c) => (c as unknown[])[1] as { text: string; kind: string },
    );
    expect(told).toHaveLength(2);
    expect(told.every((t) => t.kind === "feed")).toBe(true);
    expect(told[0]?.text).toContain("‘Standup’");
    expect(told[1]?.text).toContain("이번 주 한도가 거의 찼어요");
    expect(d.said).toEqual([]);
    d.attention.take(OPEN);
    await d.settle();
    expect(d.said).toEqual([]);
    expect(d.briefed).toEqual([]);
    off();
    d.off();
  });

  it("with no page open the lines wait for the return (#1371)", async () => {
    const d = desk({}, [standup]);
    const phone = { call: vi.fn(async () => ({ delivered: 0 })) };
    const off = mountPhoneTell(phone as never, d.attention);
    d.attention.take(room("away"));
    await d.settle();
    await d.settle();
    d.push(notice("이번 주 한도가 거의 찼어요"));
    await d.settle();
    await d.look();
    expect(phone.call).toHaveBeenCalledTimes(2);
    d.attention.take(OPEN);
    expect(d.said).toEqual(["그동안 두 가지가 있었어요."]);
    off();
    d.off();
  });
});
