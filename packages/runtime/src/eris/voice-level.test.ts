// How loud her voice plays (ADR 0919): each clip brought to one loudness, loud unless chosen, its
// peaks bent under full scale. The odd cases: a whisper, a clip already too loud, silence, a clip of
// one loud click, a setting written by hand, the gain's limits.
import { describe, expect, it } from "vitest";
import { CORE_SETTINGS } from "../core/defaults";
import { leveled, VOLUME_DB, VOLUME_SETTING, volumeOf } from "./voice-level";

/** A tone of `amp` peak, with silence before and after, as a sentence's clip has. */
const clip = (amp: number, n = 2400) => {
  const out = new Float32Array(n + 800);
  for (let i = 0; i < n; i++) out[i + 400] = amp * Math.sin((2 * Math.PI * 220 * i) / 24_000);
  return out;
};
/** dBFS RMS over the samples that sound. */
const loudness = (samples: Float32Array) => {
  const on = [...samples].filter((v) => Math.abs(v) >= 10 ** (-50 / 20));
  return 20 * Math.log10(Math.sqrt(on.reduce((a, v) => a + v * v, 0) / on.length));
};
const peak = (samples: Float32Array) => Math.max(...[...samples].map(Math.abs));

describe("her voice's loudness", () => {
  it("is loud unless the person chose otherwise, and the setting says so", () => {
    expect(CORE_SETTINGS[VOLUME_SETTING]).toMatchObject({
      kind: "string",
      default: "loud",
      choices: ["quiet", "normal", "loud"],
    });
    expect(volumeOf(undefined)).toBe("loud");
    expect(volumeOf("LOUD")).toBe("loud");
    expect(volumeOf(3)).toBe("loud");
    expect(volumeOf("quiet")).toBe("quiet");
    expect(VOLUME_DB.loud).toBeGreaterThan(VOLUME_DB.normal);
    expect(VOLUME_DB.normal).toBeGreaterThan(VOLUME_DB.quiet);
  });

  it("brings a quiet clip up to the loudness chosen, its peaks under full scale", () => {
    const quiet = clip(0.1);
    for (const db of [VOLUME_DB.normal, VOLUME_DB.quiet]) {
      const out = leveled(quiet, db);
      expect(loudness(out)).toBeCloseTo(db, 0);
      expect(peak(out)).toBeLessThan(1);
    }
    // Loud bends the peaks, so it comes out near the target and never past full scale.
    const loud = leveled(quiet, VOLUME_DB.loud);
    expect(loudness(loud)).toBeGreaterThan(VOLUME_DB.normal);
    expect(peak(loud)).toBeLessThan(1);
  });

  it("brings a clip too loud down, and leaves its silence silent", () => {
    const out = leveled(clip(0.3), VOLUME_DB.quiet);
    expect(loudness(out)).toBeCloseTo(VOLUME_DB.quiet, 0);
    // At most 12 dB quieter: a clip at full scale comes down that far and no further.
    const full = clip(0.99);
    expect(loudness(full) - loudness(leveled(full, VOLUME_DB.quiet))).toBeCloseTo(12, 0);
    expect(out[0]).toBe(0);
    expect(out.at(-1)).toBe(0);
  });

  it("makes a whisper at most 18 dB louder, and leaves a silent clip as it is", () => {
    const whisper = clip(0.02);
    expect(loudness(leveled(whisper, VOLUME_DB.loud)) - loudness(whisper)).toBeCloseTo(18, 0);
    const silent = new Float32Array(1000);
    expect(leveled(silent, VOLUME_DB.loud)).toBe(silent);
    expect(leveled(new Float32Array(0), VOLUME_DB.loud)).toHaveLength(0);
  });

  it("never lets one loud click past full scale", () => {
    const click = new Float32Array(2400);
    click[100] = 1;
    click[101] = -1;
    const out = leveled(click, VOLUME_DB.loud);
    expect(peak(out)).toBeLessThanOrEqual(1);
  });
});
