/**
 * Acceptance tests of #1735 (ADR 0832): live subtitles on her HUD. While they run the HUD's view
 * carries them, with Listening off too, the app heard named by its process for the shell to stand
 * under its window; alongside her spoken turn they ride on its view; once they end the HUD hides
 * again, and a HUD the person closed opens for new subtitles.
 */
import { describe, expect, it } from "vitest";
import { ManualClock } from "../clock";
import { Hud, type HudAct, type HudHost, type HudSubtitles, type HudView } from "./hud";

function setup(listening = false) {
  const clock = new ManualClock();
  const sent: Array<HudView | null> = [];
  const acts = new Set<(act: HudAct) => void>();
  const host: HudHost = {
    show: (view) => sent.push(view),
    reset: () => {},
    acts: (listener) => {
      acts.add(listener);
      return () => acts.delete(listener);
    },
  };
  const hud = new Hud({ host, on: () => listening, lang: () => "en", clock });
  const press = (act: HudAct) => {
    for (const listener of acts) listener(act);
  };
  return { hud, sent, last: () => sent.at(-1), press };
}

const subtitles: HudSubtitles = {
  app: "zoom.us",
  pid: 600,
  lines: [{ text: "We could ship on Friday." }, { text: "Can you send the deck?", asked: "you" }],
};

describe("live subtitles on her HUD", () => {
  it("show with Listening off, naming the app heard for the shell", () => {
    const { hud, last } = setup(false);
    hud.subtitles(subtitles);
    expect(last()).toMatchObject({ ring: "subtitles", subtitles, line: "", choices: [] });
    expect(last()?.subtitles?.pid).toBe(600);
  });

  it("hide once they end", () => {
    const { hud, last } = setup(false);
    hud.subtitles(subtitles);
    hud.subtitles(null);
    expect(last()).toBeNull();
  });

  it("ride along her spoken turn", () => {
    const { hud, last } = setup(true);
    hud.subtitles(subtitles);
    hud.woke();
    hud.tick("listening", null);
    expect(last()).toMatchObject({ ring: "listening", subtitles });
  });

  it("a HUD the person closed opens for new subtitles", () => {
    const { hud, last, press } = setup(false);
    hud.subtitles(subtitles);
    press({ act: "close" });
    expect(last()).toBeNull();
    hud.subtitles(null);
    hud.subtitles({ ...subtitles, lines: [{ text: "Next call.", pending: true }] });
    expect(last()?.subtitles?.lines).toEqual([{ text: "Next call.", pending: true }]);
  });
});
