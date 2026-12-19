/**
 * Acceptance tests of #1735 (ADR 0832): the sharing rule of live subtitles. Nothing of them shows
 * while the screen is shared, also when the person keeps her HUD while sharing; what was said
 * meanwhile never shows afterwards, only what comes next; and while they run her answers are aloud
 * only into headphones, the person's own choice of text answers kept throughout and after.
 */
import type { AttentionSignal, AttentionState } from "@endue-ai/bridge";
import { describe, expect, it } from "vitest";
import { Attention, OPEN } from "../attention/state";
import { Lines } from "./lines";
import { aloudWhileSubtitles, quietAnswers, Shown, subtitlesShow } from "./rule";

const state = (active: AttentionSignal[], over: Partial<AttentionState> = {}): AttentionState => ({
  ...OPEN,
  active,
  // `hud` true: the person chose to keep her HUD while sharing.
  hud: true,
  since: "2026-12-19T10:00:00.000Z",
  ...over,
});

describe("the sharing rule", () => {
  it("subtitles never show while the screen is shared, whatever her HUD may do", () => {
    expect(subtitlesShow(state([]))).toBe(true);
    expect(subtitlesShow(state(["meeting"]))).toBe(true);
    expect(subtitlesShow(state(["meeting", "sharing"]))).toBe(false);
    expect(subtitlesShow(state(["sharing"], { hud: true }))).toBe(false);
    expect(subtitlesShow(state(["presenting"]))).toBe(true);
  });

  it("lines heard while hidden do not show afterwards, only the next ones", () => {
    const lines = new Lines({ translated: false });
    const shown = new Shown();
    const hear = (n: number, text: string) => {
      shown.heard(n);
      lines.heard(n, text, true);
    };
    hear(0, "Before the screen was shared.");
    expect(lines.shown(shown.after()).map((l) => l.n)).toEqual([0]);
    shown.room(subtitlesShow(state(["sharing"])), lines.newest());
    expect(shown.hidden()).toBe(true);
    hear(1, "Said while the screen was shared.");
    hear(2, "Also said while it was shared.");
    shown.room(subtitlesShow(state([])), lines.newest());
    expect(shown.hidden()).toBe(false);
    expect(lines.shown(shown.after())).toEqual([]);
    hear(3, "Said after the sharing ended.");
    expect(lines.shown(shown.after()).map((l) => l.n)).toEqual([3]);
  });

  it("her answers are aloud only into headphones while subtitles run", () => {
    expect(aloudWhileSubtitles(state(["meeting"], { output: "headphones" }))).toBe(true);
    expect(aloudWhileSubtitles(state(["meeting"], { output: "speakers" }))).toBe(false);
    expect(aloudWhileSubtitles(state(["meeting"]))).toBe(false);

    const attention = new Attention();
    attention.take(state(["meeting"], { output: "speakers" }));
    let answersInText = false;
    const store = {
      get: () => ({ answersInText }),
      set: (patch: { answersInText: boolean }) => {
        answersInText = patch.answersInText;
      },
    };
    const off = quietAnswers(store, attention, () => false);
    expect(answersInText).toBe(true);
    attention.take(state(["meeting"], { output: "headphones" }));
    expect(answersInText).toBe(false);
    attention.take(state(["meeting"], { output: "speakers" }));
    expect(answersInText).toBe(true);
    off();
    expect(answersInText).toBe(false);
  });

  it("the person's own choice of text answers holds into headphones and after", () => {
    const attention = new Attention();
    attention.take(state([], { output: "headphones" }));
    let answersInText = true;
    const store = {
      get: () => ({ answersInText }),
      set: (patch: { answersInText: boolean }) => {
        answersInText = patch.answersInText;
      },
    };
    const off = quietAnswers(store, attention, () => true);
    expect(answersInText).toBe(true);
    off();
    expect(answersInText).toBe(true);
  });
});
