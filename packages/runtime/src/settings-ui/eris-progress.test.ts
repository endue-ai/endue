// @vitest-environment jsdom
// Settings › Eris voice › Progress (ADR 0670, #1322): progress by voice on or off, the least
// interval between lines, the percentage on or off, each writing the desk's own key and following
// a change made elsewhere. With them, her check before she says a task is done (ADR 0671, #1323).
import { describe, expect, it } from "vitest";
import { CORE_SETTINGS } from "../core/defaults";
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

describe("Settings › Eris voice › Progress", () => {
  it("has progress by voice, the interval and the percentage, each writing its key", () => {
    const { settings, pane, q } = mount();
    const group = pane.el.querySelector('[data-group="eris-progress"]');
    expect(group?.querySelector("h3")?.textContent).toBe("Progress");
    const voice = q<HTMLInputElement>("eris-progress-voice");
    expect(voice.checked).toBe(true);
    voice.checked = false;
    voice.dispatchEvent(new Event("change"));
    expect(settings.get("desk.eris.progress.voice")).toBe(false);
    const every = q<HTMLSelectElement>("eris-progress-every");
    expect(every.value).toBe("15");
    expect([...every.options].map((o) => o.textContent)).toEqual([
      "10 seconds",
      "15 seconds",
      "30 seconds",
      "60 seconds",
    ]);
    every.value = "30";
    every.dispatchEvent(new Event("change"));
    expect(settings.get("desk.eris.progress.every")).toBe(30);
    const percent = q<HTMLInputElement>("eris-progress-percent");
    expect(percent.checked).toBe(true);
    percent.checked = false;
    percent.dispatchEvent(new Event("change"));
    expect(settings.get("desk.eris.progress.percent")).toBe(false);
  });

  it("follows a change made elsewhere, in the person's language", () => {
    const { settings, q, pane } = mount("ko");
    expect(pane.el.querySelector('[data-group="eris-progress"] h3')?.textContent).toBe("진행 상황");
    settings.set("desk.eris.progress.every", 45);
    expect(q<HTMLSelectElement>("eris-progress-every").value).toBe("45");
    settings.set("desk.eris.progress.voice", false);
    expect(q<HTMLInputElement>("eris-progress-voice").checked).toBe(false);
  });

  it("has her check before she says done, on by default, writing desk.eris.check", () => {
    const { settings, q, pane } = mount("ko");
    const check = q<HTMLInputElement>("eris-check");
    const row = pane.el.querySelector(
      '[data-group="eris-progress"] [data-setting="desk.eris.check"]',
    );
    expect(row?.textContent).toContain("끝내기 전 확인");
    expect(check.checked).toBe(true);
    check.checked = false;
    check.dispatchEvent(new Event("change"));
    expect(settings.get("desk.eris.check")).toBe(false);
    settings.set("desk.eris.check", true);
    expect(check.checked).toBe(true);
  });
});
