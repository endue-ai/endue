// Back from away, Eris catches the person up in one line (ADR 0629, ADR 0631, #1350).
import type { AttentionSignal, AttentionState } from "@endue-ai/bridge";
import { describe, expect, it } from "vitest";
import { dayOf } from "../eris/manner";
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
    d.push(notice("Mira가 승인을 기다려요"));
    await d.settle();
    expect(d.said).toEqual([]);
    expect(d.aloud).not.toHaveBeenCalled();

    d.attention.take(OPEN);
    expect(d.said).toEqual(["그동안 두 가지가 있었어요."]);
    expect(d.aloud).toHaveBeenLastCalledWith("그동안 두 가지가 있었어요.", "ko");
    expect(d.briefed).toHaveLength(1);
    expect(d.briefed[0]?.startsWith("그동안: ")).toBe(true);
    expect(d.briefed[0]).toContain("‘Standup’");
    expect(d.briefed[0]).toContain("Mira가 승인을 기다려요");

    d.later(GAP_MS * 2);
    await d.look();
    expect(d.said).toHaveLength(1);
    d.off();
  });

  it("back with one line held, she says it as usual", async () => {
    const d = desk();
    d.attention.take(room("away"));
    await d.settle();
    d.push(notice("Mira가 승인을 기다려요"));
    await d.settle();
    expect(d.said).toEqual([]);
    d.attention.take(OPEN);
    expect(d.said).toEqual(["Mira가 승인을 기다려요. Fleet 열어볼까요?"]);
    expect(d.briefed).toEqual([]);
    d.off();
  });

  it("what she caught up on is counted", async () => {
    const d = desk({}, [standup]);
    d.attention.take(room("away"));
    await d.settle();
    await d.settle();
    d.push(notice("Mira가 승인을 기다려요"));
    await d.settle();
    d.attention.take(OPEN);
    d.off();
    await d.settle();
    const kept = d.kept.get(COUNTS_KEY) as { days: Record<string, unknown> };
    expect(kept.days[dayOf(T0)]).toEqual({ calendar: { said: 1 }, fleet: { said: 1 } });
  });
});
