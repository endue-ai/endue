// @vitest-environment jsdom
// Settings › Eris voice › Work islands (ADR 0800): the switch writes the desk's own key and
// follows a change made elsewhere.
import { describe, expect, it } from "vitest";
import { CORE_SETTINGS } from "../core/defaults";
import { ISLANDS_ON, islandsOn } from "../islands/settings";
import { Settings } from "../settings";
import { mountErisVoiceSettings } from "./eris-voice";

function mount(language: "en" | "ko" = "en") {
  const settings = new Settings();
  settings.setDefaults(CORE_SETTINGS);
  const pane = mountErisVoiceSettings({
    settings,
    commands: { has: () => false, run: async () => {} } as never,
    language,
    navigate: () => {},
  });
  document.body.replaceChildren(pane.el);
  const group = pane.el.querySelector('[data-group="eris-islands"]');
  const on = pane.el.querySelector<HTMLInputElement>('[data-key="eris-islands-on"]');
  if (!group || !on) throw new Error("no Work islands group");
  return { settings, pane, group, on };
}

describe("Settings › Eris voice › Work islands", () => {
  it("is on by default, and the switch writes its key", () => {
    const { settings, pane, group, on } = mount();
    expect(group.querySelector("h3")?.textContent).toBe("Work islands");
    expect(on.checked).toBe(true);
    expect(islandsOn(settings)).toBe(true);
    on.checked = false;
    on.dispatchEvent(new Event("change"));
    expect(settings.get(ISLANDS_ON)).toBe(false);
    expect(islandsOn(settings)).toBe(false);
    pane.dispose();
  });

  it("follows a change made elsewhere and says it in Korean", () => {
    const { settings, pane, group, on } = mount("ko");
    expect(group.querySelector("h3")?.textContent).toBe("작업 섬");
    settings.set(ISLANDS_ON, false);
    expect(on.checked).toBe(false);
    pane.dispose();
  });
});
