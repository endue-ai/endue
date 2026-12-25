// @vitest-environment jsdom
// Settings › General › Eris in a folder (ADR 0892, ADR 0893): the rules for her command lines and
// how long one request may go on, each writing the desk's own key and following a change made
// elsewhere; a line that is no rule is named, since the core leaves it out.
import { LANGUAGES } from "@endue-ai/bridge";
import { afterEach, describe, expect, it } from "vitest";
import { CORE_SETTINGS } from "../core/defaults";
import { Settings } from "../settings";
import { WORK_MINUTES, WORK_RULES, WORK_STEPS, WORK_TOKENS } from "../work/settings";
import { mountWorkSettings } from "./eris-work";

const mounted: { dispose(): void }[] = [];
afterEach(() => {
  for (const one of mounted.splice(0)) one.dispose();
});

function mount(language: (typeof LANGUAGES)[number] = "en", kept: Record<string, unknown> = {}) {
  const settings = new Settings();
  settings.setDefaults(CORE_SETTINGS);
  for (const [key, value] of Object.entries(kept)) settings.set(key, value);
  const group = mountWorkSettings(settings, language);
  mounted.push(group);
  document.body.replaceChildren(group.el);
  const field = <T extends HTMLElement>(key: string) =>
    group.el.querySelector<T>(`[data-key="setting-${key}"]`) as T;
  return {
    settings,
    group,
    rules: field<HTMLTextAreaElement>(WORK_RULES),
    steps: field<HTMLSelectElement>(WORK_STEPS),
    minutes: field<HTMLSelectElement>(WORK_MINUTES),
    tokens: field<HTMLSelectElement>(WORK_TOKENS),
    wrong: () => group.el.querySelector('[data-role="wrong"]')?.textContent,
  };
}

const words = (select: HTMLSelectElement) => [...select.options].map((o) => o.textContent);
const change = (el: HTMLTextAreaElement | HTMLSelectElement, value: string) => {
  el.value = value;
  el.dispatchEvent(new Event("change"));
};

describe("Settings › General › Eris in a folder", () => {
  it("keeps the rules one a line", () => {
    const { settings, rules, wrong } = mount();
    expect(rules.value).toBe("");
    expect(rules.placeholder).toContain("deny git push");
    change(rules, "  allow npm test\n\n\n deny git push ");
    expect(settings.get(WORK_RULES)).toBe("allow npm test\ndeny git push");
    expect(rules.value).toBe("allow npm test\ndeny git push");
    expect(wrong()).toBe("");
    expect(rules.getAttribute("aria-invalid")).toBe("false");
  });

  it("names the lines that are no rule, and keeps what was written", () => {
    const { settings, rules, wrong } = mount();
    change(rules, "npm test\nask docker");
    expect(wrong()).toBe("Line 1 is not a rule. Start it with allow, ask or deny, then a command.");
    expect(rules.getAttribute("aria-invalid")).toBe("true");
    change(rules, "npm test\nask docker\nrm");
    expect(wrong()).toBe(
      "Lines 1, 3 are not rules. Start each with allow, ask or deny, then a command.",
    );
    expect(settings.get(WORK_RULES)).toBe("npm test\nask docker\nrm");
    change(rules, "");
    expect(wrong()).toBe("");
  });

  it("shows rules written elsewhere, and none for a value that is no text", () => {
    const { settings, rules, wrong } = mount("en", { [WORK_RULES]: "allow ls; no" });
    expect(rules.value).toBe("allow ls; no");
    expect(wrong()).toContain("Line 1");
    settings.set(WORK_RULES, "deny rm");
    expect(rules.value).toBe("deny rm");
    expect(wrong()).toBe("");
    settings.set(WORK_RULES, 7);
    expect(rules.value).toBe("");
  });

  it("offers how many steps and how long, and any other value it was given", () => {
    const { settings, steps, minutes } = mount();
    expect(steps.value).toBe("200");
    expect(words(steps)).toEqual(["50 steps", "100 steps", "200 steps", "400 steps"]);
    expect(minutes.value).toBe("60");
    expect(words(minutes)).toEqual(["15 minutes", "30 minutes", "1 hour", "2 hours", "4 hours"]);
    change(steps, "400");
    change(minutes, "240");
    expect([settings.get(WORK_STEPS), settings.get(WORK_MINUTES)]).toEqual([400, 240]);
    settings.set(WORK_STEPS, 75);
    settings.set(WORK_MINUTES, 90);
    expect([steps.value, minutes.value]).toEqual(["75", "90"]);
    expect(words(steps)).toContain("75 steps");
    expect(words(minutes)).toContain("90 minutes");
    settings.set(WORK_STEPS, 100);
    expect(words(steps)).not.toContain("75 steps");
  });

  it("limits the tokens only when asked to, and says a round number in short", () => {
    const { settings, tokens } = mount();
    expect(tokens.value).toBe("0");
    expect(words(tokens)).toEqual([
      "No limit",
      "500K tokens",
      "1M tokens",
      "2M tokens",
      "5M tokens",
    ]);
    change(tokens, "1000000");
    expect(settings.get(WORK_TOKENS)).toBe(1_000_000);
    settings.set(WORK_TOKENS, 12_345);
    expect(words(tokens)[1]).toBe("12,345 tokens");
    change(tokens, "0");
    expect(settings.get(WORK_TOKENS)).toBe(0);
    expect(words(mount("ko").tokens)).toContain("토큰 100만개");
    expect(words(mount("fr").tokens)).toContain("1\u00a0M de jetons");
  });

  it("is worded in each of the desk's languages", () => {
    const titles = LANGUAGES.map((language) => {
      const { group, minutes } = mount(language);
      expect(group.el.textContent).not.toMatch(/work\.|\{/u);
      expect(words(minutes)).toHaveLength(5);
      return group.el.querySelector("h3")?.textContent;
    });
    expect(new Set(titles).size).toBe(LANGUAGES.length);
    expect(mount("ko").group.el.querySelector("h3")?.textContent).toBe("폴더에서 일하는 Eris");
  });

  it("stops following once it is gone", () => {
    const { settings, group, rules } = mount();
    group.dispose();
    settings.set(WORK_RULES, "deny rm");
    expect(rules.value).toBe("");
  });
});
