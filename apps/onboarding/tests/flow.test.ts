import { describe, expect, it } from "vitest";
import {
  examplesFor,
  layoutName,
  matchExample,
  nextScene,
  order,
  RESUMABLE,
  resumeAt,
  standing,
} from "../ui/flow.js";
import { EXAMPLES } from "../ui/script.js";
import { useWords } from "./words";

useWords("en");

describe("first-run scene order (docs/ko/first-run-scenario.md)", () => {
  it("runs scenes 3 to 10 in order, and never asks the person's name", () => {
    expect(order()).toEqual([
      "microphone",
      "setup",
      "sign-in",
      "desk",
      "agents",
      "task",
      "layout",
      "outro",
    ]);
    expect(nextScene("agents", {})).toBe("task");
    expect(nextScene("outro", {})).toBeNull();
  });

  it("asks for the microphone, then what to switch on, each a question of its own (ADR 0997)", () => {
    expect(nextScene("microphone", { micAsked: true })).toBe("setup");
    // Whatever the microphone's answer was, the card comes: neither answer decides it.
    expect(nextScene("microphone", { micAsked: true, listening: false })).toBe("setup");
    expect(nextScene("setup", { micAsked: true, setup: { hey: false } })).toBe("sign-in");
    expect(nextScene("setup", { micAsked: true, setup: { hey: true } })).toBe("hey");
    expect(order()).not.toContain("name");
    expect(RESUMABLE).toContain("setup");
    expect(RESUMABLE).not.toContain("name");
  });

  it("a first run quit at an older desk's name question goes on after the microphone", () => {
    expect(resumeAt("name")).toBe("setup");
    // What that run had answered stays answered: the card and her name are not asked twice.
    const older = { micAsked: true, name: "Ada", setup: { hey: false } };
    expect(nextScene(resumeAt("name"), older)).toBe("sign-in");
    expect(nextScene(resumeAt("name"), { ...older, skipped: true })).toBe("task");
    for (const scene of RESUMABLE) expect(resumeAt(scene)).toBe(scene);
    // The arrival and the greeting start over, and so does anything the store holds by mistake.
    for (const scene of ["arrival", "greeting", "welcome-back", "", undefined, null, 3, {}]) {
      expect(resumeAt(scene)).toBeNull();
    }
  });

  it("asks both at the first task after Skip intro", () => {
    const state = { skipped: true };
    expect(nextScene("sign-in", state)).toBe("desk");
    expect(nextScene("agents", state)).toBe("microphone");
    expect(nextScene("microphone", { ...state, micAsked: true })).toBe("setup");
    expect(nextScene("setup", { ...state, micAsked: true, setup: { hey: false } })).toBe("task");
  });

  it("does not ask twice when Skip intro came after the microphone or the card", () => {
    expect(nextScene("agents", { skipped: true, micAsked: true })).toBe("setup");
    expect(nextScene("agents", { skipped: true, micAsked: true, setup: { hey: false } })).toBe(
      "task",
    );
    // A card answered with nothing kept is answered all the same.
    expect(nextScene("microphone", { micAsked: true, setup: {} })).toBe("sign-in");
  });

  it("leaves endue's agents out outside the service region", () => {
    expect(order({ region: false })).not.toContain("agents");
    expect(nextScene("desk", { region: false })).toBe("task");
  });

  it("knows what stands already when a first run resumes", () => {
    expect(standing("sign-in", {})).toEqual({ frame: false, agents: false });
    expect(standing("agents", {})).toEqual({ frame: true, agents: false });
    expect(standing("task", {})).toEqual({ frame: true, agents: true });
    expect(standing("microphone", { skipped: true })).toEqual({ frame: true, agents: true });
    expect(RESUMABLE).not.toContain("arrival");
    expect(RESUMABLE).not.toContain("greeting");
  });
});

describe("answers", () => {
  it("keeps a layout's name without its full stop", () => {
    expect(layoutName("Morning.")).toBe("Morning");
    expect(layoutName("  Deep work!  ")).toBe("Deep work");
    expect(layoutName("   ")).toBe("");
    // Overlong, Korean, and one that is only its full stop.
    expect(layoutName("가".repeat(40))).toHaveLength(24);
    expect(layoutName("아침 회의。")).toBe("아침 회의");
    expect(layoutName("...")).toBe("");
  });

  it("offers only examples whose source is connected, and always Plan my week", () => {
    expect(examplesFor([], EXAMPLES).map((e: { text: string }) => e.text)).toEqual([
      "Plan my week",
    ]);
    expect(examplesFor(["calendar"], EXAMPLES).map((e: { kind: string }) => e.kind)).toEqual([
      "tomorrow",
      "week",
    ]);
    expect(examplesFor(["folder", "calendar", "mail"], EXAMPLES)).toHaveLength(3);
  });

  it("recognises a typed example and leaves anything else to the brain", () => {
    expect(matchExample("what's on tomorrow", EXAMPLES)).toBe("tomorrow");
    expect(matchExample("Plan my week.", EXAMPLES)).toBe("week");
    expect(matchExample("Write a haiku", EXAMPLES)).toBeNull();
  });
});
