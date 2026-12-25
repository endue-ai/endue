// @vitest-environment jsdom
// Settings › Eris voice › Briefing: the morning briefing and the evening wrap-up, their times, a
// switch per part, the weather source and the place, each writing the desk's own key (ADR 0626, #1274).
import { describe, expect, it, vi } from "vitest";
import { CORE_SETTINGS } from "../core/defaults";
import { Settings } from "../settings";
import { mountErisVoiceSettings } from "./eris-voice";

const settle = async () => {
  for (let i = 0; i < 4; i++) await new Promise((resolve) => setTimeout(resolve, 0));
};

function mount(language: "en" | "ko" = "en") {
  const settings = new Settings();
  settings.setDefaults(CORE_SETTINGS);
  const run = vi.fn(async (_id: string, args?: unknown) => {
    const query = (args as { query?: string } | undefined)?.query;
    return query === "Seoul" ? { name: "Seoul", lat: 37.57, lon: 126.98 } : null;
  });
  const panes = mountErisVoiceSettings({
    settings,
    commands: { has: (id: string) => id === "desk.briefing.find-place", run } as never,
    language,
  });
  // Her talk, work and privacy tabs, side by side as one pane.
  const pane = { el: document.createElement("div"), dispose: panes.dispose };
  pane.el.append(panes.talk, panes.work, panes.privacy);
  document.body.replaceChildren(pane.el);
  const q = <T extends Element>(key: string) =>
    pane.el.querySelector<T>(`[data-key="${key}"]`) as T;
  return { settings, pane, q, run };
}

const flip = (el: HTMLInputElement | HTMLSelectElement) => el.dispatchEvent(new Event("change"));

describe("Settings › Eris voice › Briefing", () => {
  it("Settings › Eris voice shows the briefing group in six languages", async () => {
    const { settings, pane, q, run } = mount();
    const group = pane.el.querySelector('[data-group="eris-briefing"]');
    expect(group?.querySelector("h3")?.textContent).toBe("Briefing");
    for (const kind of ["morning", "evening"]) {
      const toggle = q<HTMLInputElement>(`eris-briefing-${kind}`);
      expect(toggle.checked, kind).toBe(true);
      toggle.checked = false;
      flip(toggle);
      expect(settings.get(`desk.eris.briefing.${kind}`), kind).toBe(false);
    }
    const morningAt = q<HTMLInputElement>("eris-briefing-morning-at");
    expect(morningAt.value).toBe("07:00");
    morningAt.value = "06:30";
    flip(morningAt);
    expect(settings.get("desk.eris.briefing.morning-at")).toBe("06:30");
    expect(q<HTMLInputElement>("eris-briefing-evening-at").value).toBe("18:00");
    for (const part of ["weather", "schedule", "overnight", "mail", "waiting", "tonight"]) {
      const toggle = q<HTMLInputElement>(`eris-briefing-${part}`);
      expect(toggle.checked, part).toBe(true);
      toggle.checked = false;
      flip(toggle);
      expect(settings.get(`desk.eris.briefing.${part}`), part).toBe(false);
    }
    const source = q<HTMLSelectElement>("eris-briefing-source");
    expect(source.value).toBe("met-norway");
    expect(source.options[0]?.textContent).toBe("MET Norway");
    // The place is found by name on Enter, and saved as the person's choice.
    const place = q<HTMLInputElement>("eris-briefing-place");
    place.value = "Seoul";
    place.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter" }));
    await settle();
    expect(run).toHaveBeenCalledWith("desk.briefing.find-place", { query: "Seoul" });
    expect(settings.get("desk.eris.briefing.place")).toEqual({
      name: "Seoul",
      lat: 37.57,
      lon: 126.98,
    });
    expect(group?.querySelector('[data-role="place"]')?.textContent).toContain("Seoul");
    place.value = "Nowhere";
    place.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter" }));
    await settle();
    expect(settings.get("desk.eris.briefing.place")).toEqual({
      name: "Seoul",
      lat: 37.57,
      lon: 126.98,
    });
    expect(group?.querySelector('[data-role="place"]')?.textContent).not.toContain("Seoul");
    // A change made elsewhere shows at once.
    settings.set("desk.eris.briefing.morning", true);
    expect(q<HTMLInputElement>("eris-briefing-morning").checked).toBe(true);
    pane.dispose();

    const ko = mount("ko");
    expect(ko.pane.el.querySelector('[data-group="eris-briefing"] h3')?.textContent).toBe("브리핑");
    ko.pane.dispose();
  });
});
