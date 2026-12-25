// Acceptance tests of #1281, #1283 and #1312: while the screen is shared, her HUD's host shows
// nothing, and what it was last asked to show comes back after; a brief line shows on its own for a
// while and gives way to her turn; one rule says whether anything of hers shows over other apps.
import type { AttentionState } from "@endue-ai/bridge";
import { describe, expect, it } from "vitest";
import type { HudAct, HudHost, HudView } from "../eris/hud";
import { ATTENTION_SETTINGS, WHILE_SHARING } from "./settings";
import { Attention, OPEN, showsOverApps } from "./state";
import { veilHud } from "./veil";

const sharing: AttentionState = { ...OPEN, active: ["sharing"], voice: false, hud: false };

describe("her HUD while sharing", () => {
  it("while sharing the HUD shows nothing and comes back after", () => {
    const shown: (HudView | null)[] = [];
    const host: HudHost = { show: (view) => shown.push(view), acts: () => () => {} };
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
    // Sharing with the HUD kept: nothing hides.
    attention.take({ ...sharing, hud: true });
    expect(shown).toHaveLength(3);
    veiled.dispose();
  });

  it("a brief shows on the HUD and gives way to her turn", () => {
    const shown: (HudView | null)[] = [];
    let act: ((a: { act: "pick"; n: number } | { act: "close" }) => void) | undefined;
    const host: HudHost = {
      show: (view) => shown.push(view),
      acts: (listener) => {
        act = listener;
        return () => {};
      },
    };
    const timers: (() => void)[] = [];
    const clock = {
      after: (_ms: number, callback: () => void) => {
        timers.push(callback);
        return () => {};
      },
    };
    let allowed = true;
    const attention = new Attention();
    const veiled = veilHud(host, attention, { allowed: () => allowed, lang: () => "ko", clock });
    const acts: unknown[] = [];
    veiled.acts((a) => acts.push(a));

    // Shown without Listening, as a finished line with nothing to pick.
    expect(veiled.brief("그동안: 빌드 실패, 회의 10분 전")).toBe(true);
    expect(shown).toEqual([
      {
        ring: "done",
        heard: "",
        line: "그동안: 빌드 실패, 회의 10분 전",
        follow: 0,
        choices: [],
        lang: "ko",
      },
    ]);
    // A close on it ends the brief and does not reach her HUD.
    act?.({ act: "close" });
    expect(shown.at(-1)).toBeNull();
    expect(acts).toEqual([]);

    // Its time passes: what her HUD showed before comes back.
    const turn = { ring: "speaking" } as unknown as HudView;
    veiled.show(turn);
    veiled.brief("그동안: 메일 한 통");
    timers.at(-1)?.();
    expect(shown.at(-1)).toBe(turn);

    // Her next turn wins over a brief.
    veiled.brief("그동안: 메일 한 통");
    const next = { ring: "listening" } as unknown as HudView;
    veiled.show(next);
    expect(shown.at(-1)).toBe(next);
    timers.at(-1)?.();
    expect(shown.at(-1)).toBe(next);
    act?.({ act: "close" });
    expect(acts).toEqual([{ act: "close" }]);

    // Not while the screen is shared, nor with her HUD turned off.
    const count = shown.length;
    attention.take(sharing);
    expect(veiled.brief("그동안: 메일 한 통")).toBe(false);
    attention.take(OPEN);
    allowed = false;
    expect(veiled.brief("그동안: 메일 한 통")).toBe(false);
    expect(shown.length).toBe(count + 2);
    veiled.dispose();
  });

  it("a press that opens the desk, a line typed on it and Listening pass a brief", () => {
    let act: ((a: HudAct) => void) | undefined;
    const host: HudHost = {
      show: () => {},
      acts: (listener) => {
        act = listener;
        return () => {};
      },
    };
    const clock = { after: () => () => {} };
    const veiled = veilHud(host, new Attention(), { allowed: () => true, lang: () => "ko", clock });
    const acts: HudAct[] = [];
    veiled.acts((a) => acts.push(a));
    for (const passes of [
      { act: "say", text: "메일 열어줘" },
      { act: "listen" },
      { act: "open" },
    ] as HudAct[]) {
      veiled.brief("그동안: 메일 한 통");
      act?.(passes);
      expect(acts.at(-1)).toEqual(passes);
    }
    // What the brief does not offer is still its own close.
    act?.({ act: "pick", n: 1 });
    expect(acts).toHaveLength(3);
    veiled.dispose();
  });

  it("every surface follows one sharing rule", () => {
    expect(showsOverApps(OPEN)).toBe(true);
    expect(showsOverApps(sharing)).toBe(false);
    expect(showsOverApps({ ...sharing, hud: true })).toBe(true);
    // The HUD veil reads the same rule: shown, hidden while sharing, back after.
    const shown: (HudView | null)[] = [];
    const host: HudHost = { show: (v) => shown.push(v), acts: () => () => {} };
    const attention = new Attention();
    const veiled = veilHud(host, attention);
    const view = { text: "보고서" } as unknown as HudView;
    veiled.show(view);
    attention.take(sharing);
    expect(shown.at(-1)).toBe(null);
    attention.take(OPEN);
    expect(shown.at(-1)).toBe(view);
    veiled.dispose();
    // The while-sharing choice speaks for every surface she draws over other apps.
    const said = ATTENTION_SETTINGS[WHILE_SHARING]?.description ?? "";
    for (const surface of ["HUD", "marks", "answer cards", "progress lines"])
      expect(said, surface).toContain(surface);
  });
});
