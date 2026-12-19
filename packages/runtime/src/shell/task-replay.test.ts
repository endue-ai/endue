/**
 * Acceptance tests of #1734 (ADR 0831): a task whose turn went to another app's window has a replay,
 * and its Replay opens `endue.replay` on that turn; a task that stayed on the desk has none.
 */
import { describe, expect, test } from "vitest";
import { openReplay, REPLAY_OPEN, replayable } from "./task-replay";

const row = (os?: string) => ({
  key: os ?? "desk",
  state: "done",
  calls: 1,
  ...(os ? { os } : {}),
});

describe("a task's replay", () => {
  test("is there once the task went to another app's window under its turn", () => {
    expect(replayable({ turnId: "turn-41", steps: [row("Mail")] as never })).toBe(true);
    expect(replayable({ turnId: "turn-41", steps: [row()] as never })).toBe(false);
    expect(replayable({ steps: [row("Mail")] as never })).toBe(false);
  });

  test("opens the replays' window on the task's turn", async () => {
    const ran: Array<[string, unknown]> = [];
    const commands = {
      run: async (id: string, args?: unknown) => {
        ran.push([id, args]);
        return { opened: true };
      },
    };
    await openReplay(commands, { turnId: "turn-41" });
    expect(ran).toEqual([[REPLAY_OPEN, { id: "turn-41" }]]);
    await openReplay(commands, {});
    expect(ran).toHaveLength(1);
  });
});
