// @vitest-environment jsdom
// Acceptance tests of #1263 (VC-05): Settings › Eris voice holds Listening, her name learned
// again, the follow-up window, her earcons and a way to the approval level; each row reads and
// writes the setting the rest of the desk uses, at once; it is found in all six languages.
// #1262 (VC-04) adds the HUD over other apps: a switch, and a row that puts it back at the top.
// #1272 (JV-03) adds what Eris sees in the app in front: a switch, and the apps kept out of it.
// #1279 (JV-09) adds her manner: how she addresses the person and how much she says.
// ADR 0788 adds how she answers: aloud and on the screen, or text only.
import { LANGUAGES } from "@endue-ai/bridge";
import { describe, expect, it } from "vitest";
import {
  CORE_SETTINGS,
  ERIS_ADDRESS,
  ERIS_ANSWERS,
  ERIS_CONTEXT,
  ERIS_CONTEXT_SKIP,
  ERIS_TALK,
} from "../core/defaults";
import { EARCONS_SETTING } from "../eris/earcons";
import { FOLLOW_UP_SETTING } from "../eris/follow";
import { HEY_SETTING, LISTEN, RELEARN } from "../eris/hey";
import { HUD_SETTING } from "../eris/hud";
import { ISLAND_SETTING } from "../eris/island";
import { Settings } from "../settings";
import { settingsText } from "./copy";
import { mountErisVoiceSettings } from "./eris-voice";
import { findPlace, findSections } from "./panels";

function mount(wake = true) {
  const settings = new Settings();
  settings.setDefaults(CORE_SETTINGS);
  const ran: string[] = [];
  const commands = {
    has: (id: string) => wake && (id === LISTEN || id === RELEARN),
    run: async (id: string) => {
      ran.push(id);
      // As the rail's button does once the microphone is allowed.
      if (id === LISTEN) settings.set(HEY_SETTING, settings.get(HEY_SETTING) !== true);
    },
  };
  const panes = mountErisVoiceSettings({ settings, commands: commands as never, language: "en" });
  // Her talk, work and privacy tabs, side by side as one pane.
  const pane = { el: document.createElement("div"), ...panes };
  pane.el.append(panes.talk, panes.work, panes.privacy);
  document.body.replaceChildren(pane.el);
  const q = <T extends Element>(key: string) => pane.el.querySelector<T>(`[data-key="${key}"]`);
  return { settings, pane, q, ran };
}

describe("Settings › Eris voice", () => {
  it("keeps listening 8 seconds by default, and the menu sets off, 5, 8 or 15", () => {
    const { settings, q } = mount();
    const menu = q<HTMLSelectElement>("eris-follow-up") as HTMLSelectElement;
    expect(menu.value).toBe("8");
    expect([...menu.options].map((o) => o.textContent)).toEqual([
      "Off",
      "5 seconds",
      "8 seconds",
      "15 seconds",
    ]);
    menu.value = "0";
    menu.dispatchEvent(new Event("change"));
    expect(settings.get(FOLLOW_UP_SETTING)).toBe(0);
    // A change made elsewhere shows at once.
    settings.set(FOLLOW_UP_SETTING, 15);
    expect(menu.value).toBe("15");
  });

  it("sounds are on by default, and the switch turns them off", () => {
    const { settings, q } = mount();
    const sounds = q<HTMLInputElement>("eris-earcons") as HTMLInputElement;
    expect(sounds.checked).toBe(true);
    sounds.click();
    expect(settings.get(EARCONS_SETTING)).toBe(false);
    settings.set(EARCONS_SETTING, true);
    expect(sounds.checked).toBe(true);
  });

  it("Listening and her name run her commands, and show only where the desk hears her name", async () => {
    const { settings, q, ran } = mount();
    const listen = q<HTMLInputElement>("eris-listen") as HTMLInputElement;
    expect(listen.checked).toBe(false);
    listen.click();
    await Promise.resolve();
    expect(ran).toEqual([LISTEN]);
    expect(settings.get(HEY_SETTING)).toBe(true);
    expect(listen.checked).toBe(true);
    q<HTMLButtonElement>("eris-relearn")?.click();
    expect(ran).toEqual([LISTEN, RELEARN]);

    const bare = mount(false);
    expect(bare.q("eris-listen")).toBeNull();
    expect(bare.q("eris-relearn")).toBeNull();
    expect(bare.q("eris-follow-up")).not.toBeNull();
  });

  it("shows the HUD over other apps by default; the switch hides it, and nothing moves it (ADR 0846)", () => {
    const { settings, q } = mount();
    const hud = q<HTMLInputElement>("eris-hud") as HTMLInputElement;
    expect(hud.checked).toBe(true);
    hud.click();
    expect(settings.get(HUD_SETTING)).toBe(false);
    settings.set(HUD_SETTING, true);
    expect(hud.checked).toBe(true);
    // It hangs from the top of the display: no row puts it back anywhere.
    expect(q("eris-hud-reset")).toBeNull();
    expect(findSections("hud")).toContain("voice");
  });

  it("rests over other apps as an island by default; the switch leaves the HUD to her turns", () => {
    const { settings, q } = mount();
    const island = q<HTMLInputElement>("eris-island") as HTMLInputElement;
    expect(island.checked).toBe(true);
    island.click();
    expect(settings.get(ISLAND_SETTING)).toBe(false);
    settings.set(ISLAND_SETTING, true);
    expect(island.checked).toBe(true);
    expect(findSections("island")).toContain("voice");
  });

  it("what Eris sees has a switch and a skip list", () => {
    const { settings, q } = mount();
    const sees = q<HTMLInputElement>("eris-context") as HTMLInputElement;
    const skip = q<HTMLInputElement>("eris-context-skip") as HTMLInputElement;
    expect(sees.checked).toBe(true);
    expect(skip.value).toBe("");
    sees.click();
    expect(settings.get(ERIS_CONTEXT)).toBe(false);
    settings.set(ERIS_CONTEXT, true);
    expect(sees.checked).toBe(true);
    skip.value = " com.example.Bank ,, com.apple.Notes ";
    skip.dispatchEvent(new Event("change"));
    expect(settings.get(ERIS_CONTEXT_SKIP)).toBe("com.example.Bank, com.apple.Notes");
    settings.set(ERIS_CONTEXT_SKIP, "com.apple.mail");
    expect(skip.value).toBe("com.apple.mail");
    expect(findSections("what eris sees")).toContain("voice");
    expect(findSections("지금 보는")).toContain("voice");
  });

  it("her character: a form of address and how talkative she is", () => {
    const { settings, q } = mount();
    const address = q<HTMLInputElement>("eris-address") as HTMLInputElement;
    const talk = q<HTMLSelectElement>("eris-talk") as HTMLSelectElement;
    expect(address.value).toBe("");
    expect(talk.value).toBe("brief");
    expect([...talk.options].map((o) => o.value)).toEqual(["brief", "normal", "chatty"]);
    address.value = "  보스 ";
    address.dispatchEvent(new Event("change"));
    expect(settings.get(ERIS_ADDRESS)).toBe("보스");
    talk.value = "chatty";
    talk.dispatchEvent(new Event("change"));
    expect(settings.get(ERIS_TALK)).toBe("chatty");
    settings.set(ERIS_ADDRESS, "Tony");
    settings.set(ERIS_TALK, "normal");
    expect(address.value).toBe("Tony");
    expect(talk.value).toBe("normal");
    for (const lang of LANGUAGES) {
      expect(findSections(settingsText(lang, "erisManner").toLowerCase()), lang).toContain("voice");
    }
  });

  it("how she answers: aloud and on the screen by default, or text only", () => {
    const { settings, q } = mount();
    const answers = q<HTMLSelectElement>("eris-answers") as HTMLSelectElement;
    expect(answers.value).toBe("voice");
    expect([...answers.options].map((o) => o.value)).toEqual(["voice", "text"]);
    answers.value = "text";
    answers.dispatchEvent(new Event("change"));
    expect(settings.get(ERIS_ANSWERS)).toBe("text");
    settings.set(ERIS_ANSWERS, "voice");
    expect(answers.value).toBe("voice");
    for (const lang of LANGUAGES) {
      expect(findSections(settingsText(lang, "erisAnswers").toLowerCase()), lang).toContain(
        "voice",
      );
    }
  });

  it("holds the approval level in its Work tab, not in General (ADR 0945)", () => {
    const { pane, settings } = mount();
    const level = pane.work.querySelector<HTMLSelectElement>('[data-key="desk.eris.approvals"]');
    expect(level?.value).toBe("important");
    expect(pane.talk.querySelector('[data-key="desk.eris.approvals"]')).toBeNull();
    if (!level) throw new Error("no approval level in Work");
    level.value = "every";
    level.dispatchEvent(new Event("change"));
    expect(settings.get("desk.eris.approvals")).toBe("every");
    expect(findPlace("ask before eris acts")).toEqual([{ section: "voice", tab: "work" }]);
  });

  it("puts her talk under four headings: listening, speaking, speaking first, words", () => {
    const { pane } = mount();
    expect(
      [...pane.talk.querySelectorAll(".settings-part-title")].map((t) => t.textContent),
    ).toEqual(["Listening", "Speaking", "Speaking first and briefings", "Words and phrases"]);
    expect(pane.talk.querySelector('[data-key="eris-follow-up"]')?.closest(".settings-part")).toBe(
      pane.talk.querySelector(".settings-part"),
    );
  });

  it("is a section of its own, found in every language", () => {
    expect(findSections("follow-up")).toContain("voice");
    expect(findSections("에리스 음성")).toContain("voice");
    for (const lang of LANGUAGES) {
      expect(findSections(settingsText(lang, "erisEarcons").toLowerCase()), lang).toContain(
        "voice",
      );
      expect(settingsText(lang, "eris"), lang).not.toBe("");
    }
  });
});
