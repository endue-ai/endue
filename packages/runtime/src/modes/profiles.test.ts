// A profile's mode as the shell reads and writes it: what it keeps of Eris and of triggers (ADR 0502).
import type { ProfileContribution } from "@endue-ai/bridge";
import { describe, expect, it } from "vitest";
import { baseMode, MODE, profileMode, recipeOf } from "./profiles";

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
