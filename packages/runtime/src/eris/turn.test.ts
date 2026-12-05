// @vitest-environment jsdom
// Stop reaches her turn in the core (ER-04): before the core has named the turn, the stop waits for
// its name and goes then; with nothing running, there is nothing to stop.
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ShellCtx } from "../shell/context";
import { emptyState, Store } from "../shell/state";
import { mountTurns } from "./turn";

function turns() {
  const stop = vi.fn(async () => ({ stopped: true }));
  const ctx = {
    store: new Store(emptyState("en")),
    ticker: { now: () => 0 },
    bridge: { brain: { stop } },
    eris: { setState: () => {} },
  } as unknown as ShellCtx;
  return { t: mountTurns(ctx), stop };
}

afterEach(() => document.body.replaceChildren());

describe("stopping her turn", () => {
  it("a_stop_before_the_turn_is_named_goes_once_it_is", () => {
    const { t, stop } = turns();
    expect(t.stop()).toBe(false);
    const turn = t.begin("write me a long plan");
    expect(t.stop()).toBe(true);
    expect(stop).not.toHaveBeenCalled();
    turn.hooks.started?.("turn-1");
    expect(stop).toHaveBeenCalledExactlyOnceWith("turn-1");
  });

  it("a_stop_after_the_turn_is_named_goes_at_once_and_a_new_turn_starts_clean", () => {
    const { t, stop } = turns();
    const first = t.begin("one");
    first.hooks.started?.("turn-1");
    t.stop();
    expect(stop).toHaveBeenCalledExactlyOnceWith("turn-1");
    first.end({ text: "Stopped.", reason: "stopped" });
    // The next turn is not stopped by the last one's Stop.
    const next = t.begin("two");
    next.hooks.started?.("turn-2");
    expect(stop).toHaveBeenCalledOnce();
  });
});
