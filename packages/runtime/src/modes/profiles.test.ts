// Whether endue AI hears and speaks for Eris while signed in (ADR 0515): a profile says so in
// `eris.manner.cloudVoice`; one written before it was there reads as on, and only `false` turns it off.
import { describe, expect, it } from "vitest";
import { activeMode, baseMode, cloudVoiceOn, profileMode } from "./profiles";
import type { ModeEris } from "./types";

const eris = (manner: Partial<ModeEris["manner"]>): ModeEris => ({
  scope: { folders: [], calendar: false, mail: false, mic: "off" },
  manner: { interrupt: "attention-only", voice: true, greeting: "", ...manner },
});

describe("eris.manner.cloudVoice", () => {
  it("a profile that does not name it hears and speaks through endue AI", () => {
    expect(cloudVoiceOn(baseMode({}).eris)).toBe(true);
    expect(cloudVoiceOn(baseMode({ eris: eris({}) }).eris)).toBe(true);
    expect(cloudVoiceOn(eris({ cloudVoice: true }))).toBe(true);
  });

  it("only false keeps her voice on this computer", () => {
    const base = baseMode({});
    const own = profileMode(
      {
        id: "focus",
        name: "Focus",
        settings: { "desk.shell.mode": { eris: eris({ cloudVoice: false }) } },
      } as Parameters<typeof profileMode>[0],
      base,
    );
    expect(cloudVoiceOn(own.eris)).toBe(false);
  });
});

describe("activeMode", () => {
  it("is the mode the desk wears, or the first one when its id is gone", () => {
    const one = baseMode({});
    const two = { ...baseMode({}), manifest: { ...one.manifest, id: "focus" } };
    expect(activeMode({ modes: [one, two], modeId: "focus" })).toBe(two);
    expect(activeMode({ modes: [one, two], modeId: "gone" })).toBe(one);
    expect(activeMode({ modes: [], modeId: "focus" })).toBeUndefined();
  });
});
