// @vitest-environment jsdom
// Settings › Eris voice › How Eris is doing: each measure over 7 and 30 days against its target,
// the switch that turns counting on and off, and Erase counts (ADR 0665, #1319).
import { describe, expect, it, vi } from "vitest";
import { CORE_SETTINGS } from "../core/defaults";
import { readMetrics } from "../metrics/mount";
import { lastDays, localDay, METRICS_KEY } from "../metrics/tally";
import { Settings } from "../settings";
import { mountErisVoiceSettings } from "./eris-voice";

const T0 = new Date(2026, 11, 12, 15, 0).getTime();
const DAY_MS = 86_400_000;

const settle = async () => {
  for (let i = 0; i < 6; i++) await new Promise((resolve) => setTimeout(resolve, 0));
};

function mount(language: "en" | "ko" = "en") {
  const settings = new Settings();
  settings.setDefaults(CORE_SETTINGS);
  const kept = new Map<string, unknown>([
    [
      METRICS_KEY,
      {
        version: 1,
        days: {
          [localDay(T0)]: {
            counts: { "request.done": 9, "request.failed": 1, "wake.heard": 10, "wake.missed": 2 },
            ms: { "first-sound": { "16": 3 } },
          },
          [localDay(T0 - 20 * DAY_MS)]: { counts: { "request.failed": 10 }, ms: {} },
        },
      },
    ],
  ]);
  const ctx = {
    wall: () => T0,
    bridge: {
      storage: {
        get: async (key: string) => kept.get(key),
        set: async (key: string, value: unknown) => void kept.set(key, value),
      },
    },
    runtime: { settings },
  };
  const run = vi.fn(async (id: string) => {
    if (id === "desk.eris.metrics.read") return readMetrics(ctx);
    if (id === "desk.eris.metrics.erase") {
      kept.set(METRICS_KEY, { version: 1, days: {} });
      return { erased: true };
    }
    return null;
  });
  const pane = mountErisVoiceSettings({
    settings,
    commands: { has: (id: string) => id.startsWith("desk.eris.metrics."), run } as never,
    language,
    navigate: () => {},
  });
  document.body.replaceChildren(pane.el);
  const group = () => pane.el.querySelector<HTMLElement>('[data-group="eris-metrics"]');
  const measure = (id: string) => group()?.querySelector<HTMLElement>(`[data-measure="${id}"]`);
  return { settings, pane, group, measure, run, kept };
}

describe("Settings › Eris voice › How Eris is doing", () => {
  it("shows each measure for 7 and 30 days with its target and whether it is met", async () => {
    expect(lastDays(T0, 1)).toEqual([localDay(T0)]);
    const { group, measure, pane } = mount();
    await settle();
    expect(group()?.querySelector("h3")?.textContent).toBe("How Eris is doing");
    const done = measure("requestsDone");
    expect(done?.querySelector("span")?.textContent).toBe("Requests done");
    expect(done?.textContent).toContain("Target: 85% or more.");
    expect(done?.querySelector('[data-role="values"]')?.textContent).toBe(
      "7 days: 90% · 30 days: 45%",
    );
    expect(done?.querySelector('[data-role="verdict"]')?.textContent).toBe(
      "On target over the last 7 days.",
    );
    const missed = measure("missedCalls");
    expect(missed?.dataset.verdict).toBe("missed");
    expect(missed?.querySelector('[data-role="verdict"]')?.textContent).toBe(
      "Off target over the last 7 days.",
    );
    expect(measure("firstSoundP50")?.querySelector('[data-role="values"]')?.textContent).toBe(
      "7 days: 0.8 s · 30 days: 0.8 s",
    );
    expect(measure("firstSoundP50")?.textContent).toContain("Target: 1 s or less.");
    const none = measure("timingNotes");
    expect(none?.querySelector('[data-role="values"]')?.textContent).toBe(
      "7 days: none yet · 30 days: none yet",
    );
    expect(none?.querySelector('[data-role="verdict"]')?.textContent).toBe(
      "Nothing counted in the last 7 days.",
    );
    pane.dispose();
  });

  it("speaks Korean too", async () => {
    const { group, measure, pane } = mount("ko");
    await settle();
    expect(group()?.querySelector("h3")?.textContent).toBe("Eris 품질 지표");
    expect(measure("requestsDone")?.querySelector('[data-role="values"]')?.textContent).toBe(
      "7일: 90% · 30일: 45%",
    );
    pane.dispose();
  });

  it("the switch writes desk.eris.metrics and says counting is off", async () => {
    const { settings, group, pane } = mount();
    await settle();
    const on = group()?.querySelector<HTMLInputElement>('[data-key="eris-metrics"]');
    expect(on?.checked).toBe(true);
    if (on) {
      on.checked = false;
      on.dispatchEvent(new Event("change"));
    }
    expect(settings.get("desk.eris.metrics")).toBe(false);
    await settle();
    expect(group()?.querySelector('[data-role="off"]')?.textContent).toBe("Counting is off.");
    pane.dispose();
  });

  it("Erase counts asks once more, then erases", async () => {
    const { group, run, measure, pane } = mount();
    await settle();
    const erase = group()?.querySelector<HTMLButtonElement>('[data-key="eris-metrics-erase"]');
    erase?.click();
    expect(erase?.textContent).toBe("Erase all counts");
    expect(run).not.toHaveBeenCalledWith("desk.eris.metrics.erase");
    erase?.click();
    await settle();
    expect(run).toHaveBeenCalledWith("desk.eris.metrics.erase");
    expect(erase?.textContent).toBe("Erase counts");
    expect(measure("requestsDone")?.dataset.verdict).toBe("none");
    pane.dispose();
  });
});
