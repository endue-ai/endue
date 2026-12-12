// Acceptance test of #1281 (JV-11): while the screen is shared, her HUD's host shows nothing, and
// what it was last asked to show comes back after.
import type { AttentionState } from "@endue-ai/bridge";
import { describe, expect, it } from "vitest";
import type { HudHost, HudView } from "../eris/hud";
import { Attention, OPEN } from "./state";
import { veilHud } from "./veil";

const sharing: AttentionState = { ...OPEN, active: ["sharing"], voice: false, hud: false };

describe("her HUD while sharing", () => {
  it("while sharing the HUD shows nothing and comes back after", () => {
    const shown: (HudView | null)[] = [];
    let resets = 0;
    const host: HudHost = {
      show: (view) => shown.push(view),
      reset: () => resets++,
      acts: () => () => {},
    };
    const attention = new Attention();
    const veiled = veilHud(host, attention);
    const view = { text: "불 꺼 줘" } as unknown as HudView;
    veiled.show(view);
    expect(shown).toEqual([view]);
    attention.take(sharing);
    expect(shown).toEqual([view, null]);
    const later = { text: "스크린샷 찍었어요" } as unknown as HudView;
    veiled.show(later);
    expect(shown).toHaveLength(2);
    attention.take({ ...sharing, active: ["sharing", "typing"] });
    expect(shown).toHaveLength(2);
    attention.take(OPEN);
    expect(shown).toEqual([view, null, later]);
    veiled.reset();
    expect(resets).toBe(1);
    // Sharing with the HUD kept: nothing hides.
    attention.take({ ...sharing, hud: true });
    expect(shown).toHaveLength(3);
    veiled.dispose();
  });
});
