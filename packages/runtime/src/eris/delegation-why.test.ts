// What the task panel says of a handed task (CX-04, #1489, ADR 0763): why Eris chose the agent,
// and the session it continues as that session was before the run.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { desk } from "./delegation-desk-test";

const SESSION = "5b1c2d3e-0000-4000-8000-000000000001";
const flush = () => vi.advanceTimersByTimeAsync(0);

describe("why an agent, and the session it continues", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("keeps her reason on the row and refuses one past 140 characters", async () => {
    const d = desk();
    await flush();
    await d.delegate({ agent: "codex", task: "Plan it", why: "  Codex has the most limit left. " });
    expect(d.row("batch-1-1")?.why).toBe("Codex has the most limit left.");
    await expect(
      d.delegate({ agent: "codex", task: "Plan more", why: "x".repeat(141) }),
    ).rejects.toThrow("Say why this agent in 1 to 140 characters.");
    await expect(d.delegate({ agent: "codex", task: "Plan again", why: " " })).rejects.toThrow(
      "Say why this agent",
    );
  });

  it("reads the continued session's title and last activity before the run starts", async () => {
    const d = desk({
      transcripts: {
        [SESSION]: {
          session: { title: "Export button", updatedAt: "2026-12-14T13:40:00Z" },
          messages: [],
        },
      },
    });
    await flush();
    await d.delegate({
      agent: "claude",
      task: "Finish it",
      session: SESSION,
      why: "It holds the work.",
    });
    await flush();
    expect(d.local.bridge.transcript).toHaveBeenCalledWith("claude", SESSION, 1);
    // Read before agents.ask was asked: the run makes the session active again.
    const read = d.local.bridge.transcript.mock.invocationCallOrder[0] ?? 0;
    const asked = d.local.bridge.ask.mock.invocationCallOrder[0] ?? 0;
    expect(read).toBeLessThan(asked);
    expect(d.row("batch-1-1")).toMatchObject({
      sessionTitle: "Export button",
      sessionAt: "2026-12-14T13:40:00Z",
      why: "It holds the work.",
    });
  });

  it("starts anyway when the session cannot be read", async () => {
    const d = desk();
    await flush();
    await d.delegate({ agent: "claude", task: "Finish it", session: SESSION });
    await flush();
    expect(d.local.bridge.ask).toHaveBeenCalled();
    expect(d.row("batch-1-1")?.sessionAt).toBeUndefined();
  });
});
