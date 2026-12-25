// A profile's mode as the shell reads and writes it: what it keeps of Eris and of triggers (ADR 0502),
// and whether endue AI hears and speaks for Eris while signed in (ADR 0515): a profile says so in
// `eris.manner.cloudVoice`; one written before it was there reads as on, and only `false` turns it off.
import type { ProfileContribution } from "@endue-ai/bridge";
import { describe, expect, it } from "vitest";
import { activeMode, baseMode, cloudVoiceOn, MODE, profileMode, recipeOf } from "./profiles";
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

describe("a mode's recipe", () => {
  it("a mode keeps no triggers", () => {
    const triggers = { manual: true, time: "07:00-10:00", calendar: "focus" };
    const base = baseMode({ icon: "sparkle", triggers });
    const profile: ProfileContribution = {
      id: "morning",
      name: "Morning",
      settings: { [MODE]: { icon: "sunrise", triggers } },
    };
    const mode = profileMode(profile, base);
    expect("triggers" in base).toBe(false);
    expect("triggers" in mode).toBe(false);
    expect("triggers" in recipeOf(mode)).toBe(false);
  });

  it("keeps Eris's manner as the recipe says, the base's when it says none", () => {
    const manner = { interrupt: "none" as const, voice: false, greeting: "Focus time." };
    const scope = { folders: [], calendar: false, mail: false, mic: "off" as const };
    const base = baseMode({});
    const mode = profileMode(
      { id: "deep", name: "Deep work", settings: { [MODE]: { eris: { scope, manner } } } },
      base,
    );
    expect(mode.eris.manner).toEqual(manner);
    expect(recipeOf(mode).eris).toEqual({ scope, manner });
    expect(profileMode({ id: "plain", name: "Plain" }, base).eris).toEqual(base.eris);
  });
});
