// @vitest-environment jsdom
// Settings › Eris voice › Your words (#1318, ADR 0696): one comma separated line, kept as the
// desk's list `desk.eris.words`, each word once; a change made elsewhere shows at once.
import { describe, expect, it } from "vitest";
import { CORE_SETTINGS, ERIS_WORDS } from "../core/defaults";
import { Settings } from "../settings";
import { mountErisVoiceSettings } from "./eris-voice";
import { keptWords, MOST_WORDS, wordsOf } from "./eris-words";

function mount(language: "en" | "ko" = "en") {
  const settings = new Settings();
  settings.setDefaults(CORE_SETTINGS);
  const panes = mountErisVoiceSettings({
    settings,
    commands: { has: () => false, run: async () => {} } as never,
    language,
  });
  // Her talk, work and privacy tabs, side by side as one pane.
  const pane = { el: document.createElement("div"), dispose: panes.dispose };
  pane.el.append(panes.talk, panes.work, panes.privacy);
  document.body.replaceChildren(pane.el);
  const input = pane.el.querySelector<HTMLInputElement>('[data-key="eris-words"]');
  if (!input) throw new Error("no words row");
  return { settings, pane, input };
}

describe("Settings › Eris voice › Your words", () => {
  it("keeps the line typed as the list of the person's words", () => {
    const { settings, pane, input } = mount();
    const group = pane.el.querySelector('[data-group="eris-words"]');
    expect(group?.querySelector("h3")?.textContent).toBe("Your words");
    expect(input.value).toBe("");
    input.value = " Kairos, Orbis ,, kairos, 영화 모드 ";
    input.dispatchEvent(new Event("change"));
    expect(settings.get(ERIS_WORDS)).toEqual(["Kairos", "Orbis", "영화 모드"]);
    expect(input.value).toBe("Kairos, Orbis, 영화 모드");
  });

  it("shows a change made elsewhere at once", () => {
    const { settings, pane, input } = mount("ko");
    expect(pane.el.querySelector('[data-group="eris-words"] h3')?.textContent).toBe("내 단어");
    settings.set(ERIS_WORDS, ["Seed", "Muse"]);
    expect(input.value).toBe("Seed, Muse");
    pane.dispose();
    settings.set(ERIS_WORDS, ["Late"]);
    expect(input.value).toBe("Seed, Muse");
  });

  it("takes at most what a recogniser can, each word at most 40 characters", () => {
    const many = Array.from({ length: 150 }, (_, i) => `word${i}`).join(", ");
    expect(wordsOf(many)).toHaveLength(MOST_WORDS);
    expect(wordsOf("a".repeat(60))[0]).toHaveLength(40);
    expect(wordsOf("시드、뮤즈，틴")).toEqual(["시드", "뮤즈", "틴"]);
    expect(keptWords([1, "Seed", null, "Seed"])).toEqual(["Seed"]);
    expect(keptWords("Aurora, Tin")).toEqual(["Aurora", "Tin"]);
    expect(keptWords(undefined)).toEqual([]);
  });
});
