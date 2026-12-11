// @vitest-environment jsdom
// Fleet first on the agent bar (ADR 0542): its number is Needs you's total, pushed by Fleet with each
// change of the count and asked for when Fleet registers and when the clock alone changes it; at
// zero, no number; while Fleet is off, no control.
import { afterEach, describe, expect, it, vi } from "vitest";
import type { CommandSpec } from "../commands";
import { EPOCH, testDesk } from "../surface/endue/test-desk";
import { BAR_FLEET, FLEET_ATTENTION, FLEET_OPEN } from "./bar-fleet";
import { mountSideBar } from "./SideBar";

const offs: (() => void)[] = [];
afterEach(() => {
  for (const off of offs.splice(0)) off();
  document.body.replaceChildren();
  vi.useRealTimers();
});

/** Fleet as the bar sees it: commands that register and go, and a count over runs that change. */
function fleet() {
  let on = false;
  let waiting = 2;
  let changesAt: string | undefined;
  const defined = new Map<string, CommandSpec>();
  const changes = new Set<() => void>();
  const ran: string[] = [];
  const answer = () => ({
    waiting,
    failed: 0,
    quiet: 0,
    unseen: 0,
    total: waiting,
    ...(changesAt ? { changesAt } : {}),
  });
  const commands = {
    define: (id: string, spec: CommandSpec) => {
      defined.set(id, spec);
      return () => defined.delete(id);
    },
    has: (id: string) => on && id.startsWith("desk.fleet."),
    onChange: (listener: () => void) => {
      changes.add(listener);
      return () => changes.delete(listener);
    },
    run: async (id: string, args?: unknown) => {
      ran.push(id);
      if (id === FLEET_ATTENTION) return answer();
      if (id === FLEET_OPEN) return { shown: true };
      return defined.get(id)?.run(args, {});
    },
  };
  return {
    commands,
    ran,
    turn(state: boolean) {
      on = state;
      for (const listener of changes) listener();
    },
    /** A run changes: Fleet's page counts again and tells the bar, as its page does. */
    change(count: number, next?: string) {
      waiting = count;
      changesAt = next;
      return commands.run(BAR_FLEET, answer());
    },
    later(next: string) {
      changesAt = next;
    },
  };
}

function mounted() {
  const desk = testDesk("en");
  const f = fleet();
  Object.assign(desk.ctx.runtime, { commands: f.commands });
  const root = document.createElement("div");
  document.body.append(root);
  offs.push(mountSideBar(root, desk.ctx));
  const control = () => root.querySelector<HTMLButtonElement>('[data-key="fleet"]');
  const number = () => control()?.querySelector(".bar-fleet-count")?.textContent ?? null;
  return { ...desk, root, f, control, number };
}

const flush = async () => {
  for (let i = 0; i < 4; i += 1) await Promise.resolve();
};

describe("Fleet on the agent bar", () => {
  it("shows how many runs need the person beside Fleet", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(EPOCH);
    const { root, f, control, number } = mounted();
    // Off: Fleet's commands are not registered and the bar has no control for it.
    expect(control()).toBeNull();

    f.turn(true);
    await flush();
    expect(f.ran).toContain(FLEET_ATTENTION);
    expect(root.querySelector("button")).toBe(control());
    expect(number()).toBe("2");
    expect(control()?.getAttribute("aria-label")).toBe("Fleet · Needs you: 2");

    // A run changes: the number follows before the next frame.
    await f.change(3);
    expect(number()).toBe("3");
    await f.change(0);
    expect(number()).toBeNull();
    expect(control()?.getAttribute("aria-label")).toBe("Fleet");

    // The clock alone changes the count: the bar asks again at the time the answer gave.
    await f.change(1, new Date(EPOCH + 60_000).toISOString());
    f.later(new Date(EPOCH + 120_000).toISOString());
    const asked = f.ran.filter((id) => id === FLEET_ATTENTION).length;
    await vi.advanceTimersByTimeAsync(59_000);
    expect(f.ran.filter((id) => id === FLEET_ATTENTION)).toHaveLength(asked);
    await vi.advanceTimersByTimeAsync(1_000);
    await flush();
    expect(f.ran.filter((id) => id === FLEET_ATTENTION)).toHaveLength(asked + 1);

    control()?.click();
    await flush();
    expect(f.ran.at(-1)).toBe(FLEET_OPEN);

    f.turn(false);
    expect(control()).toBeNull();
  });
});
