// Routines' held calls asked in words (ADR 0621): the answer goes back with routines.answer.
import type { RoutineHeld } from "@endue-ai/bridge";
import { afterEach, describe, expect, it } from "vitest";
import { askDesk, settle } from "./ask-desk-test";
import { answerAsk } from "./ask-mount";
import { asksFor } from "./asks";

const held = (id: string, more: Partial<RoutineHeld> = {}): RoutineHeld => ({
  heldId: id,
  routineId: "morning",
  runId: "r-1",
  command: "example.notes.add",
  title: "Add a note",
  args: {},
  heldAt: "2026-12-14T00:00:30Z",
  lapsesAt: "2026-12-15T00:00:30Z",
  state: "waiting",
  ...more,
});
const changed = (call: RoutineHeld) => ({
  event: "routines.changed",
  data: { routineId: call.routineId, held: call },
});

let offs: (() => void)[] = [];
afterEach(() => {
  for (const off of offs) off();
  offs = [];
});

describe("routines' held calls, asked in words", () => {
  it("asks a held call; yes approves, no denies, and one that stops waiting leaves", async () => {
    const d = askDesk({ held: [held("h-1")] });
    offs.push(d.off);
    await settle(d);
    expect(d.said.at(-1)).toBe("Your routine morning waits for a yes: Add a note. Shall it?");
    // Whose question it is: her island says it (ADR 0832).
    expect(asksFor(d.store).list()[0]?.from).toBe("morning");
    await answerAsk(d.ctx, "yes");
    expect(d.calls("routines.answer")).toEqual([{ heldId: "h-1", answer: "approve" }]);

    d.emit(changed(held("h-2")));
    await settle(d);
    await answerAsk(d.ctx, "no");
    expect(d.calls("routines.answer").at(-1)).toEqual({ heldId: "h-2", answer: "deny" });

    d.emit(changed(held("h-3")));
    expect(asksFor(d.store).has("held:h-3")).toBe(true);
    d.emit(changed(held("h-3", { state: "lapsed" })));
    expect(asksFor(d.store).has("held:h-3")).toBe(false);
  });

  it("a held call that sends takes the number", async () => {
    const d = askDesk({ held: [held("h-4", { command: "endue.mail.send", title: "Send mail" })] });
    offs.push(d.off);
    await settle(d);
    expect(d.said.at(-1)).toContain("Number: 38");
    await answerAsk(d.ctx, "yes");
    expect(d.calls("routines.answer")).toEqual([]);
    await answerAsk(d.ctx, "38");
    expect(d.calls("routines.answer")).toEqual([{ heldId: "h-4", answer: "approve" }]);
  });
});
