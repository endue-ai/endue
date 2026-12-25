// When Eris speaks first (ADR 0502): the profile's `interrupt`, do-not-disturb and the greeting.
import { describe, expect, it } from "vitest";
import type { ModeEris } from "../modes/types";
import { type Dnd, greetingDue, type NewsKind, speakFirst } from "./manner";

type Manner = ModeEris["manner"];
const manner = (interrupt: Manner["interrupt"], greeting = ""): Manner => ({
  interrupt,
  voice: false,
  greeting,
});
const OFF: Dnd = { on: false, allows: ["error"] };
const WAITS: NewsKind[] = ["held", "input", "failed"];

describe("speakFirst", () => {
  it("none: she never speaks first, and results wait in the notice centre", () => {
    for (const kind of [...WAITS, "ready"] as NewsKind[])
      expect(speakFirst(kind, manner("none"), OFF)).toBe("quiet");
  });

  it("attention-only: she speaks only of what waits on the person", () => {
    for (const kind of WAITS) expect(speakFirst(kind, manner("attention-only"), OFF)).toBe("say");
    expect(speakFirst("ready", manner("attention-only"), OFF)).toBe("quiet");
  });

  it("all: she also speaks of results that are ready", () => {
    for (const kind of [...WAITS, "ready"] as NewsKind[])
      expect(speakFirst(kind, manner("all"), OFF)).toBe("say");
  });

  it("do-not-disturb holds everything but what the person let through", () => {
    const dnd: Dnd = { on: true, allows: ["error"] };
    for (const kind of [...WAITS, "ready"] as NewsKind[])
      expect(speakFirst(kind, manner("all"), dnd)).toBe("hold");
    // Warnings let through: what waits on the person is spoken, a ready result (info) is held.
    const warnings: Dnd = { on: true, allows: ["warning", "error"] };
    for (const kind of WAITS) expect(speakFirst(kind, manner("all"), warnings)).toBe("say");
    expect(speakFirst("ready", manner("all"), warnings)).toBe("hold");
    // What the profile keeps quiet stays quiet in do-not-disturb too.
    expect(speakFirst("held", manner("none"), dnd)).toBe("quiet");
  });
});

describe("greetingDue", () => {
  const at = (day: number, hour: number) => new Date(2026, 11, day, hour).getTime();

  it("the greeting is due once a day", () => {
    const morning = manner("attention-only", "Good morning.");
    expect(greetingDue(morning, undefined, at(14, 8))).toBe(true);
    // The day it was given is kept; the same day it is not due again.
    expect(greetingDue(morning, "2026-12-14", at(14, 18))).toBe(false);
    expect(greetingDue(morning, "2026-12-14", at(15, 7))).toBe(true);
    expect(greetingDue(manner("attention-only"), undefined, at(14, 8))).toBe(false);
  });
});
