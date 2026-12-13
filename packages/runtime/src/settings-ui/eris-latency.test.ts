// @vitest-environment jsdom
// Acceptance test of #1271 (ADR 0611): Settings › Eris voice shows how long after the person's
// last word her first sound came: the last run and the median, her ack and her answer apart.
import { LANGUAGES } from "@endue-ai/bridge";
import { describe, expect, it } from "vitest";
import { keepLatency, type LatencyRun } from "../eris/latency";
import { settingsText } from "./copy";
import { erisLatency } from "./eris-latency";

const flush = () => new Promise((r) => setTimeout(r, 0));

describe("Settings › Eris voice › Response time", () => {
  it("Settings › Eris voice shows the last runs", async () => {
    const runs: LatencyRun[] = [
      { at: 1, ack: 420, answer: 1300, approximate: false },
      { at: 2, answer: 700, approximate: false },
      { at: 3, ack: 510, answer: 980, approximate: true },
    ];
    const el = erisLatency("en", async () => runs);
    await flush();
    const value = (key: string) =>
      el.querySelector(`[data-key="eris-latency-${key}"]`)?.textContent;
    // The last run reads as about: its voice could only say when it was handed the line.
    expect(value("ack")).toBe("Last about 510 ms · median 465 ms");
    expect(value("answer")).toBe("Last about 980 ms · median 980 ms");
    expect(el.textContent).toContain("over the last 3 spoken turns");
  });

  it("reads the runs Eris keeps, and with none it says so", async () => {
    const empty = erisLatency("ko");
    await flush();
    expect(empty.textContent).toContain(settingsText("ko", "erisLatencyNone"));
    expect(empty.querySelector('[data-key="eris-latency-answer"]')?.textContent).toBe("–");
    const values = new Map<string, unknown>();
    const log = keepLatency({
      get: async <T>(key: string) => values.get(key) as T | undefined,
      set: async (key, value) => void values.set(key, value),
    });
    await log.add({ answer: 640, approximate: false });
    const kept = erisLatency("ko");
    await flush();
    expect(kept.querySelector('[data-key="eris-latency-answer"]')?.textContent).toBe(
      "최근 640ms · 중간값 640ms",
    );
  });

  it("speaks every language of the desk", () => {
    for (const lang of LANGUAGES) {
      expect(settingsText(lang, "erisLatency")).not.toBe("");
      expect(settingsText(lang, "erisLatencyValue")).toContain("{last}");
      expect(settingsText(lang, "erisLatencyHint")).toContain("{n}");
    }
  });
});
