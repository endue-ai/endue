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

  it("shows where the time to her answer went, the median of each part", async () => {
    const runs: LatencyRun[] = [
      { at: 1, answer: 900, approximate: false },
      {
        at: 2,
        answer: 1000,
        approximate: false,
        stages: { ended: 400, heard: 500, asked: 500, first: 700, handed: 800 },
      },
      {
        at: 3,
        answer: 1300,
        approximate: false,
        stages: { ended: 800, heard: 800, asked: 810, first: 1000, handed: 1000 },
      },
    ];
    const value = async (lang: "en" | "ko", given: LatencyRun[]) => {
      const el = erisLatency(lang, async () => given);
      await flush();
      return el.querySelector('[data-key="eris-latency-stages"]')?.textContent;
    };
    expect(await value("en", runs)).toBe(
      "Pause 600 ms · Words 50 ms · Commands 5 ms · Brain 195 ms · First sentence 50 ms · Voice 250 ms",
    );
    expect(await value("ko", runs)).toBe(
      "멈춤 600ms · 받아쓰기 50ms · 명령 확인 5ms · 두뇌 195ms · 첫 문장 50ms · 목소리 250ms",
    );
    // Runs kept before the parts were: nothing to show there yet.
    expect(await value("en", [runs[0] as LatencyRun])).toBe("–");
  });

  it("wraps each part as one on a narrow window, the dot after it, the words unchanged", async () => {
    const runs: LatencyRun[] = [
      {
        at: 1,
        ack: 600,
        answer: 1000,
        approximate: false,
        stages: { ended: 400, heard: 500, asked: 500, first: 700, handed: 800 },
      },
    ];
    const parts = async (lang: "en" | "ja", key: string) => {
      const el = erisLatency(lang, async () => runs);
      await flush();
      const out = el.querySelector(`[data-key="eris-latency-${key}"]`);
      return [...(out?.querySelectorAll(":scope > span") ?? [])].map((s) => s.textContent);
    };
    expect(await parts("en", "stages")).toEqual([
      "Pause 400 ms ·",
      "Words 100 ms ·",
      "Commands 0 ms ·",
      "Brain 200 ms ·",
      "First sentence 100 ms ·",
      "Voice 200 ms",
    ]);
    expect(await parts("en", "answer")).toEqual(["Last 1000 ms ·", "median 1000 ms"]);
    // Japanese joins its two with "・" and breaks between characters: one part.
    expect(await parts("ja", "ack")).toHaveLength(1);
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
    // No line's final words came after it closed yet: nothing to count.
    expect(kept.querySelector('[data-key="eris-latency-finals"]')?.textContent).toBe("–");
  });

  it("says how often the final words changed the words that stood (ADR 0878)", async () => {
    const values = new Map<string, unknown>();
    const log = keepLatency({
      get: async <T>(key: string) => values.get(key) as T | undefined,
      set: async (key, value) => void values.set(key, value),
    });
    for (const final of ["same", "changed", undefined, "same"] as const)
      await log.add({ answer: 700, approximate: false, ...(final && { final }) });
    const kept = erisLatency("ko");
    await flush();
    expect(kept.querySelector('[data-key="eris-latency-finals"]')?.textContent).toBe(
      "3번 중 1번 말이 바뀜",
    );
    const en = erisLatency("en");
    await flush();
    expect(en.querySelector('[data-key="eris-latency-finals"]')?.textContent).toBe(
      "Changed the line in 1 of 3",
    );
  });

  it("speaks every language of the desk", () => {
    for (const lang of LANGUAGES) {
      expect(settingsText(lang, "erisLatency")).not.toBe("");
      expect(settingsText(lang, "erisLatencyValue")).toContain("{last}");
      expect(settingsText(lang, "erisLatencyHint")).toContain("{n}");
      expect(settingsText(lang, "erisLatencyStages")).not.toBe("");
      expect(settingsText(lang, "erisLatencyFinals")).not.toBe("");
      expect(settingsText(lang, "erisLatencyFinalsValue")).toContain("{changed}");
      expect(settingsText(lang, "erisLatencyFinalsValue")).toContain("{n}");
      for (const key of [
        "erisLatencyPause",
        "erisLatencyWords",
        "erisLatencyCommands",
        "erisLatencyBrain",
        "erisLatencySentence",
        "erisLatencyVoice",
      ] as const)
        expect(settingsText(lang, key)).toContain("{t}");
    }
  });
});
