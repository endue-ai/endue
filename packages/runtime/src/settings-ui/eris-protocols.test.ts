// @vitest-environment jsdom
// Settings › Eris voice › Your phrases (ADR 0622, #1275): the phrases she was taught, their steps
// one per line, an edit kept only as a teaching would be, Forget, a clash that needs "Mine wins",
// and what the setting holds that is not well formed left out.
import { describe, expect, it, vi } from "vitest";
import { CORE_SETTINGS } from "../core/defaults";
import { PROTOCOLS, VOICE_KNOWS } from "../eris/protocols";
import { Settings } from "../settings";
import { mountErisVoiceSettings } from "./eris-voice";

const settle = async () => {
  for (let i = 0; i < 4; i++) await new Promise((resolve) => setTimeout(resolve, 0));
};

const WORK = {
  phrase: "work mode",
  steps: [
    { kind: "line", text: "open Terminal" },
    { kind: "routine", id: "r-am", name: "Morning" },
    {
      kind: "agent",
      source: "local",
      agent: "codex",
      name: "Codex",
      task: "run the tests",
      goOn: true,
    },
  ],
};

function mount(protocols: unknown[], language: "en" | "ko" = "en") {
  const settings = new Settings();
  settings.setDefaults(CORE_SETTINGS);
  settings.set(PROTOCOLS, protocols);
  const run = vi.fn(async (_id: string, args?: unknown) => {
    const text = (args as { text?: string } | undefined)?.text;
    return text === "take a screenshot" ? { command: true } : {};
  });
  const panes = mountErisVoiceSettings({
    settings,
    commands: { has: (id: string) => id === VOICE_KNOWS, run } as never,
    language,
  });
  // Her talk, work and privacy tabs, side by side as one pane.
  const pane = { el: document.createElement("div"), dispose: panes.dispose };
  pane.el.append(panes.talk, panes.work, panes.privacy);
  document.body.replaceChildren(pane.el);
  const group = () => pane.el.querySelector('[data-group="eris-protocols"]') as HTMLElement;
  const cards = () => [...group().querySelectorAll<HTMLElement>(".settings-protocol")];
  const q = <T extends Element>(card: HTMLElement, key: string) =>
    card.querySelector<T>(`[data-key="${key}"]`) as T;
  return { settings, pane, group, cards, q, run };
}

const commit = (el: HTMLInputElement | HTMLTextAreaElement, value: string) => {
  el.value = value;
  el.dispatchEvent(new Event("change"));
};

describe("Settings › Eris voice › Your phrases", () => {
  it("lists each phrase with its steps one per line, in the settings' language", () => {
    const { group, cards, q } = mount([WORK]);
    expect(group().querySelector("h3")?.textContent).toBe("Your phrases");
    const [card] = cards();
    expect(q<HTMLInputElement>(card as HTMLElement, "eris-protocol-phrase").value).toBe(
      "work mode",
    );
    expect(q<HTMLTextAreaElement>(card as HTMLElement, "eris-protocol-steps").value).toBe(
      "open Terminal\nrun Morning\nask Codex to run the tests — even if it fails",
    );
    const ko = mount([WORK], "ko");
    expect(ko.group().querySelector("h3")?.textContent).toBe("내 말 명령");
    expect(
      ko.q<HTMLTextAreaElement>(ko.cards()[0] as HTMLElement, "eris-protocol-steps").value,
    ).toBe("open Terminal\nMorning 실행\nCodex에게 run the tests — 실패해도 계속");
  });

  it("keeps an edit read as a teaching is, and refuses one a teaching would not keep", async () => {
    const { settings, cards, q } = mount([
      WORK,
      { phrase: "focus", steps: [{ kind: "line", text: "mute" }] },
    ]);
    const card = cards()[0] as HTMLElement;
    commit(q(card, "eris-protocol-steps"), "open Mail\nrun Morning\nask Codex to fix the build");
    await settle();
    expect(settings.get(PROTOCOLS)).toEqual([
      {
        phrase: "work mode",
        steps: [
          { kind: "line", text: "open Mail" },
          { kind: "routine", id: "r-am", name: "Morning" },
          { kind: "agent", source: "local", agent: "codex", name: "Codex", task: "fix the build" },
        ],
      },
      { phrase: "focus", steps: [{ kind: "line", text: "mute" }] },
    ]);

    const again = cards()[0] as HTMLElement;
    commit(q(again, "eris-protocol-phrase"), "Focus!");
    await settle();
    expect(again.querySelector(".settings-protocol-note")?.textContent).toBe(
      "Another phrase already says this.",
    );
    commit(q(again, "eris-protocol-phrase"), "stop");
    await settle();
    expect(again.querySelector(".settings-protocol-note")?.textContent).toContain("1 to 16 steps");
    commit(q(again, "eris-protocol-phrase"), "work mode");
    commit(q(again, "eris-protocol-steps"), "");
    await settle();
    expect((settings.get(PROTOCOLS) as unknown[]).length).toBe(2);
  });

  it("adds a phrase from an empty card once it holds a phrase and its steps", async () => {
    const { settings, group, cards, q } = mount([WORK]);
    q<HTMLButtonElement>(group(), "eris-protocol-add").click();
    const blank = cards()[1] as HTMLElement;
    commit(q(blank, "eris-protocol-phrase"), "focus");
    await settle();
    expect(blank.querySelector(".settings-protocol-note")?.textContent).toContain("1 to 16 steps");
    expect((settings.get(PROTOCOLS) as unknown[]).length).toBe(1);
    commit(q(blank, "eris-protocol-steps"), "mute\nrun Morning");
    await settle();
    expect(settings.get(PROTOCOLS)).toEqual([
      WORK,
      {
        phrase: "focus",
        steps: [
          { kind: "line", text: "mute" },
          { kind: "routine", id: "r-am", name: "Morning" },
        ],
      },
    ]);
  });

  it("forgets a phrase", () => {
    const { settings, cards, q } = mount([WORK]);
    q<HTMLButtonElement>(cards()[0] as HTMLElement, "eris-protocol-forget").click();
    expect(settings.get(PROTOCOLS)).toEqual([]);
    expect(cards()).toHaveLength(0);
  });

  it("a phrase a built-in command says needs Mine wins", async () => {
    const { settings, cards, q, run } = mount([WORK]);
    const card = cards()[0] as HTMLElement;
    commit(q(card, "eris-protocol-phrase"), "take a screenshot");
    await settle();
    expect(run).toHaveBeenCalledWith(VOICE_KNOWS, { text: "take a screenshot", lang: "en" });
    expect(card.querySelector(".settings-protocol-note")?.textContent).toContain("Mine wins");
    const wins = q<HTMLInputElement>(card, "eris-protocol-wins");
    expect(wins.closest("label")?.hidden).toBe(false);
    expect((settings.get(PROTOCOLS) as { phrase: string }[])[0]?.phrase).toBe("work mode");
    wins.checked = true;
    wins.dispatchEvent(new Event("change"));
    await settle();
    expect(settings.get(PROTOCOLS)).toMatchObject([{ phrase: "take a screenshot", wins: true }]);
  });

  it("leaves out what is not well formed", () => {
    const { cards, group } = mount([WORK, { phrase: "", steps: [] }, "junk"]);
    expect(cards()).toHaveLength(1);
    expect(mount([]).group().querySelector('[data-key="eris-protocols-empty"]')?.textContent).toBe(
      "No phrases yet.",
    );
    expect(group().querySelector('[data-key="eris-protocols-empty"]')).toBeNull();
  });
});
