/**
 * Acceptance tests of #1733 (ADR 0824): a spoken turn whose work went behind the person says its
 * answer when they pause typing, at most a minute later; a turn that did not, or a person who is not
 * typing, hears it at once.
 */
import type { AttentionSignal, AttentionState } from "@endue-ai/bridge";
import { describe, expect, test } from "vitest";
import { Attention, OPEN } from "../attention/state";
import { ManualClock } from "../clock";
import { type Behind, behindFor, PAUSE_MOST_MS, pausing } from "./behind";
import type { Reply, TalkDeps } from "./talk-types";

const state = (...active: AttentionSignal[]): AttentionState => ({ ...OPEN, active });

function setup(typing: boolean, workBehind: boolean) {
  const clock = new ManualClock();
  const store = {};
  const behind: Behind = behindFor(store);
  const attention = new Attention();
  attention.take(state(...(typing ? (["typing"] as const) : [])));
  const deps = {
    answer: async (): Promise<Reply> => {
      clock.advance(1000);
      if (workBehind)
        behind.heard(
          { event: "computer.behind", data: { agent: "eris", app: "Numbers", covered: true } },
          clock.now(),
        );
      return { text: "I sorted 31 receipts." };
    },
  } as unknown as TalkDeps;
  const paused = pausing(deps, store, attention, clock);
  let said: string | undefined;
  const ask = () =>
    paused.answer("sort the receipts while I write").then((reply) => {
      said = reply.text;
    });
  const flush = () => new Promise((resolve) => setTimeout(resolve, 0));
  return { clock, attention, ask, flush, said: () => said };
}

describe("her answer after work behind the person", () => {
  test("waits while they type, and comes at their pause", async () => {
    const { attention, ask, flush, said } = setup(true, true);
    void ask();
    await flush();
    expect(said()).toBeUndefined();
    attention.take(state());
    await flush();
    expect(said()).toBe("I sorted 31 receipts.");
  });

  test("comes after a minute at most", async () => {
    const { clock, ask, flush, said } = setup(true, true);
    void ask();
    await flush();
    clock.advance(PAUSE_MOST_MS);
    await flush();
    expect(said()).toBe("I sorted 31 receipts.");
  });

  test("comes at once when no work went behind, or nobody types", async () => {
    for (const [typing, behind] of [
      [true, false],
      [false, true],
    ] as const) {
      const { ask, flush, said } = setup(typing, behind);
      void ask();
      await flush();
      expect(said(), `typing ${typing}, behind ${behind}`).toBe("I sorted 31 receipts.");
    }
  });
});
