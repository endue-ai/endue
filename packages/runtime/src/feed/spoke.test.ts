// What she says first is noted with its moment, so "not now" and "why now?" can name it (ADR 0632, #1384).
import type { AttentionSignal, AttentionState } from "@endue-ai/bridge";
import { describe, expect, it } from "vitest";
import { desk, notice, standup, T0 } from "./fixtures";

const OPEN: AttentionState = {
  active: [],
  unknown: [],
  voice: true,
  hud: true,
  listen: true,
  since: "",
};
const away = (...active: AttentionSignal[]): AttentionState => ({
  ...OPEN,
  active: ["away", ...active],
  voice: false,
  listen: false,
});

describe("what she says first is noted (ADR 0632)", () => {
  it("a line she tells first is noted with its moment", async () => {
    const d = desk({}, [standup]);
    await d.settle();
    await d.settle();
    expect(d.said).toHaveLength(1);
    expect(d.attention.lastSpoken()?.line).toBe(d.said[0]);
    expect(d.attention.lastSpoken()?.at).toBe(T0);
    d.off();
  });

  it("the catch-up line after away is noted", async () => {
    const d = desk({}, [standup]);
    d.attention.take(away());
    await d.settle();
    await d.settle();
    d.push(notice("Mira가 승인을 기다려요"));
    await d.settle();
    expect(d.attention.lastSpoken()).toBeUndefined();
    d.attention.take(OPEN);
    expect(d.attention.lastSpoken()?.line).toBe("그동안 두 가지가 있었어요.");
    d.off();
  });
});
