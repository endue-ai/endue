// When Eris says what her feed holds: tact over coverage (ADR 0625, #1273).
import { describe, expect, it } from "vitest";
import type { Manner } from "../eris/manner";
import { momentFor, type Signals } from "./moment";

const MANNER: Manner = { interrupt: "attention-only", voice: true, greeting: "" };
const CALM: Signals = {
  dnd: { on: false, allows: ["error"] },
  locked: false,
  busy: false,
  writing: false,
};

describe("the moment for an item", () => {
  it("holds while do-not-disturb holds its level", () => {
    const dnd = { ...CALM, dnd: { on: true, allows: ["error" as const] } };
    expect(momentFor("high", MANNER, dnd)).toBe("hold");
    expect(momentFor("urgent", MANNER, dnd)).toBe("say");
    const warnings = { ...CALM, dnd: { on: true, allows: ["error" as const, "warning" as const] } };
    expect(momentFor("high", MANNER, warnings)).toBe("say");
  });

  it("holds while she listens, thinks or speaks, or the person writes", () => {
    expect(momentFor("high", MANNER, CALM)).toBe("say");
    expect(momentFor("urgent", MANNER, { ...CALM, busy: true })).toBe("hold");
    expect(momentFor("high", MANNER, { ...CALM, writing: true })).toBe("hold");
    expect(momentFor("urgent", MANNER, { ...CALM, locked: true })).toBe("hold");
    // What the attention state will add (#1281): sharing holds all, a meeting shows only the urgent.
    expect(momentFor("urgent", MANNER, { ...CALM, sharing: true })).toBe("hold");
    expect(momentFor("urgent", MANNER, { ...CALM, meeting: true })).toBe("show");
    expect(momentFor("high", MANNER, { ...CALM, presenting: true })).toBe("hold");
  });

  it("follows the profile's manner", () => {
    expect(momentFor("normal", MANNER, CALM)).toBe("quiet");
    expect(momentFor("normal", { ...MANNER, interrupt: "all" }, CALM)).toBe("say");
    expect(momentFor("urgent", { ...MANNER, interrupt: "none" }, CALM)).toBe("quiet");
  });
});
