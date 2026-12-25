// @vitest-environment jsdom
// Settings › Eris voice › Speaking first: a switch per source of her feed, a daily limit and how
// long before a meeting she tells it, each writing the desk's own key (ADR 0625, #1273).
import { describe, expect, it } from "vitest";
import { CORE_SETTINGS } from "../core/defaults";
import { Settings } from "../settings";
import { mountErisVoiceSettings } from "./eris-voice";

/** Traffic is installed unless a test gives the app list. */
function mount(language: "en" | "ko" = "en", apps = [{ id: "endue.traffic" }]) {
  const settings = new Settings();
  settings.setDefaults(CORE_SETTINGS);
  const panes = mountErisVoiceSettings({
    settings,
    commands: { has: () => false, run: async () => {} } as never,
    language,
    hub: { apps },
  });
  // Her talk, work and privacy tabs, side by side as one pane.
  const pane = { el: document.createElement("div"), dispose: panes.dispose };
  pane.el.append(panes.talk, panes.work, panes.privacy);
  document.body.replaceChildren(pane.el);
  const q = <T extends Element>(key: string) =>
    pane.el.querySelector<T>(`[data-key="${key}"]`) as T;
  return { settings, pane, q };
}

describe("Settings › Eris voice › Speaking first", () => {
  it("Settings › Eris voice has a switch per source and a daily limit", () => {
    const { settings, pane, q } = mount();
    const group = pane.el.querySelector('[data-group="eris-feed"]');
    expect(group?.querySelector("h3")?.textContent).toBe("Speaking first");
    for (const source of ["calendar", "mail", "system", "usage", "traffic"]) {
      const toggle = q<HTMLInputElement>(`eris-feed-${source}`);
      expect(toggle.checked, source).toBe(true);
      toggle.checked = false;
      toggle.dispatchEvent(new Event("change"));
      expect(settings.get(`desk.eris.feed.${source}`), source).toBe(false);
    }
    const limit = q<HTMLSelectElement>("eris-feed-limit");
    expect(limit.value).toBe("8");
    expect([...limit.options].map((o) => o.textContent)).toEqual([
      "Never first",
      "3",
      "8",
      "15",
      "30",
    ]);
    limit.value = "0";
    limit.dispatchEvent(new Event("change"));
    expect(settings.get("desk.eris.feed.daily-limit")).toBe(0);
    const lead = q<HTMLSelectElement>("eris-feed-lead");
    expect(lead.value).toBe("10");
    lead.value = "5";
    lead.dispatchEvent(new Event("change"));
    expect(settings.get("desk.eris.feed.meeting-lead")).toBe(5);
    // A change made elsewhere shows at once.
    settings.set("desk.eris.feed.mail", true);
    expect(q<HTMLInputElement>("eris-feed-mail").checked).toBe(true);
    pane.dispose();
  });

  it("draws no Traffic switch while Traffic is not installed", () => {
    const absent = mount("en", [{ id: "endue.usage" }]);
    const group = absent.pane.el.querySelector('[data-group="eris-feed"]');
    expect(group?.querySelector('[data-key="eris-feed-traffic"]')).toBeNull();
    for (const source of ["calendar", "mail", "system", "usage"])
      expect(group?.querySelector(`[data-key="eris-feed-${source}"]`), source).not.toBeNull();
    // The setting keeps its value while the switch is not drawn.
    absent.settings.set("desk.eris.feed.traffic", false);
    absent.pane.dispose();
    const present = mount();
    const traffic = present.q<HTMLInputElement>("eris-feed-traffic");
    expect(traffic.checked).toBe(true);
    present.settings.set("desk.eris.feed.traffic", false);
    expect(traffic.checked).toBe(false);
    present.pane.dispose();
  });

  it("the pace switch is off by default, with its stretch and night hour (ADR 0627)", () => {
    const { settings, q } = mount();
    const pace = q<HTMLInputElement>("eris-feed-pace");
    expect(pace.checked).toBe(false);
    pace.checked = true;
    pace.dispatchEvent(new Event("change"));
    expect(settings.get("desk.eris.feed.pace")).toBe(true);
    const stretch = q<HTMLSelectElement>("eris-feed-pace-stretch");
    expect(stretch.value).toBe("90");
    expect([...stretch.options].map((o) => o.value)).toEqual(["45", "60", "90", "120"]);
    stretch.value = "60";
    stretch.dispatchEvent(new Event("change"));
    expect(settings.get("desk.eris.feed.pace-stretch")).toBe(60);
    const night = q<HTMLSelectElement>("eris-feed-pace-night");
    expect(night.value).toBe("23:00");
    expect([...night.options].map((o) => o.value)).toEqual([
      "21:00",
      "22:00",
      "23:00",
      "00:00",
      "01:00",
    ]);
    night.value = "22:00";
    night.dispatchEvent(new Event("change"));
    expect(settings.get("desk.eris.feed.pace-night")).toBe("22:00");
  });

  it("the habits switch is on by default (ADR 0628)", () => {
    const { settings, pane, q } = mount("ko");
    const habits = q<HTMLInputElement>("eris-feed-habits");
    expect(habits.checked).toBe(true);
    expect(habits.getAttribute("aria-label")).toBe("습관을 루틴으로");
    habits.checked = false;
    habits.dispatchEvent(new Event("change"));
    expect(settings.get("desk.eris.feed.habits")).toBe(false);
    pane.dispose();
  });

  it("content on speakers is a switch, off, and what was quieted shows with an undo (ADR 0629)", () => {
    const { settings, pane, q } = mount();
    const aloud = q<HTMLInputElement>("eris-feed-content-on-speakers");
    expect(aloud.checked).toBe(false);
    aloud.checked = true;
    aloud.dispatchEvent(new Event("change"));
    expect(settings.get("desk.eris.feed.content-on-speakers")).toBe(true);
    const row = () => pane.el.querySelector('[data-setting="desk.eris.feed.quiet"]');
    expect(row()?.querySelectorAll("[data-quiet]")).toHaveLength(0);
    settings.set("desk.eris.feed.quiet", ["mail", "system:battery"]);
    const kinds = [...(row()?.querySelectorAll<HTMLElement>("[data-quiet]") ?? [])];
    expect(kinds.map((k) => k.dataset.quiet)).toEqual(["mail", "system:battery"]);
    expect(kinds[0]?.textContent).toContain("important mail");
    kinds[0]?.querySelector("button")?.click();
    expect(settings.get("desk.eris.feed.quiet")).toEqual(["system:battery"]);
    expect(row()?.querySelectorAll("[data-quiet]")).toHaveLength(1);
    pane.dispose();
  });

  it("speaks the person's language", () => {
    const { pane, q } = mount("ko");
    expect(pane.el.querySelector('[data-group="eris-feed"] h3')?.textContent).toBe("먼저 말하기");
    expect(q<HTMLSelectElement>("eris-feed-lead").options[0]?.textContent).toBe("5분");
    pane.dispose();
  });
});
