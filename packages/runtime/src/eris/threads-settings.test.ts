// How strongly Eris's work shows (ADR 0767): rich by default, calm or off as the person sets it,
// and whether chips show.
import { describe, expect, it } from "vitest";
import { CORE_SETTINGS } from "../core/defaults";
import { Settings } from "../settings";
import {
  chipsOn,
  intensityOf,
  movesAt,
  outsideOn,
  THREADS_CHIPS,
  THREADS_INTENSITY,
  THREADS_OUTSIDE,
  THREADS_SETTINGS,
  touchesThreads,
} from "./threads-settings";

describe("how strongly her work shows", () => {
  it("is rich, with chips, until the person says otherwise, and the core declares both", () => {
    const settings = new Settings();
    settings.setDefaults(CORE_SETTINGS);
    expect(intensityOf(settings)).toBe("rich");
    expect(chipsOn(settings)).toBe(true);
    expect(intensityOf(undefined)).toBe("rich");
    expect(chipsOn(undefined)).toBe(true);
    expect(outsideOn(settings), "outside the desk too (ADR 0790)").toBe(true);
    expect(outsideOn(undefined)).toBe(true);
    for (const key of Object.keys(THREADS_SETTINGS)) expect(CORE_SETTINGS[key]).toBeDefined();
  });

  it("takes calm and off, and nothing else", () => {
    const settings = new Settings();
    settings.setDefaults(THREADS_SETTINGS);
    settings.set(THREADS_INTENSITY, "calm");
    expect(intensityOf(settings)).toBe("calm");
    settings.set(THREADS_INTENSITY, "off");
    expect(intensityOf(settings)).toBe("off");
    settings.set(THREADS_INTENSITY, "loud");
    expect(intensityOf(settings)).toBe("rich");
    settings.set(THREADS_CHIPS, false);
    expect(chipsOn(settings)).toBe(false);
    settings.set(THREADS_OUTSIDE, false);
    expect(outsideOn(settings)).toBe(false);
  });

  it("moves only when rich and motion is not reduced", () => {
    expect(movesAt("rich", false)).toBe(true);
    expect(movesAt("rich", true)).toBe(false);
    expect(movesAt("calm", false)).toBe(false);
    expect(movesAt("off", false)).toBe(false);
  });

  it("hears its own keys only", () => {
    expect(touchesThreads([THREADS_INTENSITY])).toBe(true);
    expect(touchesThreads(["desk.theme.motion", THREADS_CHIPS])).toBe(true);
    expect(touchesThreads([THREADS_OUTSIDE])).toBe(true);
    expect(touchesThreads(["desk.eris.hud"])).toBe(false);
  });
});
