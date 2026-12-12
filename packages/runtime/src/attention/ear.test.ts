// Acceptance test of #1283: the lock the Hey Eris controller follows is the shell's lock or the
// attention state's `listen` false (the screen locked or asleep as the core reads it), so her ear
// closes while either holds and opens again once both clear.
import { describe, expect, it } from "vitest";
import { earLock } from "./ear";
import { Attention, OPEN } from "./state";

describe("her ear while away", () => {
  it("her ear closes while the screen is locked or asleep", () => {
    let shell: ((locked: boolean) => void) | undefined;
    const screen = {
      locked(listener: (locked: boolean) => void) {
        shell = listener;
        listener(false);
        return () => {
          shell = undefined;
        };
      },
    };
    const attention = new Attention();
    const seen: boolean[] = [];
    const off = earLock(screen, attention)?.locked((locked) => seen.push(locked));
    expect(seen).toEqual([false]);
    attention.take({ ...OPEN, active: ["away"], voice: false, listen: false });
    expect(seen).toEqual([false, true]);
    shell?.(true);
    expect(seen).toEqual([false, true]);
    attention.take(OPEN);
    expect(seen, "the shell still says locked").toEqual([false, true]);
    shell?.(false);
    expect(seen).toEqual([false, true, false]);
    // Away by no input alone keeps her ear open.
    attention.take({ ...OPEN, active: ["away"], voice: false, listen: true });
    expect(seen).toEqual([false, true, false]);
    off?.();
    expect(shell).toBeUndefined();

    // A host that cannot tell a lock still closes her ear by the core's reading.
    const only: boolean[] = [];
    const core = new Attention();
    earLock(undefined, core)?.locked((locked) => only.push(locked));
    core.take({ ...OPEN, listen: false });
    expect(only).toEqual([false, true]);
    expect(earLock(undefined, undefined)).toBeUndefined();
  });
});
