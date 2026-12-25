// @vitest-environment jsdom
// Settings › Eris voice › Work display (ADR 0767, #1534): how strongly her work shows round the
// windows she uses and whether its chips show, each writing the desk's own key and following a
// change made elsewhere.
import { describe, expect, it } from "vitest";
import { CORE_SETTINGS } from "../core/defaults";
import { THREADS_CHIPS, THREADS_INTENSITY, THREADS_OUTSIDE } from "../eris/threads-settings";
import { Settings } from "../settings";
import { mountErisVoiceSettings } from "./eris-voice";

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
  const q = <T extends Element>(key: string) =>
    pane.el.querySelector<T>(`[data-key="${key}"]`) as T;
  return { settings, pane, q };
}

describe("Settings › Eris voice › Work display", () => {
  it("has the strength and the chips, each writing its key", () => {
    const { settings, pane, q } = mount();
    const group = pane.el.querySelector('[data-group="eris-threads"]');
    expect(group?.querySelector("h3")?.textContent).toBe("Work display");
    const strength = q<HTMLSelectElement>("eris-threads-intensity");
    expect(strength.value).toBe("rich");
    expect([...strength.options].map((o) => o.textContent)).toEqual(["Rich", "Calm", "Off"]);
    strength.value = "calm";
    strength.dispatchEvent(new Event("change"));
    expect(settings.get(THREADS_INTENSITY)).toBe("calm");
    const chips = q<HTMLInputElement>("eris-threads-chips");
    expect(chips.checked).toBe(true);
    chips.checked = false;
    chips.dispatchEvent(new Event("change"));
    expect(settings.get(THREADS_CHIPS)).toBe(false);
    // ADR 0790: whether her threads reach windows outside the desk.
    const outside = q<HTMLInputElement>("eris-threads-outside");
    expect(outside.checked).toBe(true);
    outside.checked = false;
    outside.dispatchEvent(new Event("change"));
    expect(settings.get(THREADS_OUTSIDE)).toBe(false);
    pane.dispose();
  });

  it("follows a change made elsewhere, in the person's language, and has no chips to show when off", () => {
    const { settings, q, pane } = mount("ko");
    expect(pane.el.querySelector('[data-group="eris-threads"] h3')?.textContent).toBe("작업 표시");
    const strength = q<HTMLSelectElement>("eris-threads-intensity");
    expect([...strength.options].map((o) => o.textContent)).toEqual([
      "풍부하게",
      "차분하게",
      "끄기",
    ]);
    settings.set(THREADS_INTENSITY, "off");
    expect(strength.value).toBe("off");
    expect(q<HTMLInputElement>("eris-threads-chips").disabled).toBe(true);
    expect(q<HTMLInputElement>("eris-threads-outside").disabled).toBe(true);
    settings.set(THREADS_CHIPS, false);
    expect(q<HTMLInputElement>("eris-threads-chips").checked).toBe(false);
    pane.dispose();
  });
});
