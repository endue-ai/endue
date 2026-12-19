import type { BridgeClient } from "@endue-ai/bridge";
import { expect, it, vi } from "vitest";
import { CommandError, type CommandInfo, type CommandSpec, type Commands } from "../commands";
import { installMarketTools, type MarketChoice } from "./app-tools";

/** The market tools over a fake bridge (the runtime's store) and a fake command registry. */
function tools(review: (choice: MarketChoice) => unknown, today = "2026-12-19T10:00:00") {
  const stored = new Map<string, unknown>();
  const bridge = {
    call: vi.fn(async (method: string, params: { key: string; value?: unknown }) => {
      if (method === "store.get") return { value: stored.get(params.key) };
      if (method === "store.set") {
        stored.set(params.key, params.value);
        return {};
      }
      throw new Error(`unexpected ${method}`);
    }),
  } as unknown as BridgeClient;
  const specs = new Map<string, CommandSpec>();
  const registered: CommandInfo[] = [];
  const listeners = new Set<() => void>();
  const commands = {
    define: (id: string, spec: CommandSpec) => {
      specs.set(id, spec);
      return () => specs.delete(id);
    },
    list: () => registered,
    onChange: (listener: () => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  } as unknown as Commands;
  const clock = { now: new Date(today) };
  installMarketTools(bridge, commands, review, { now: () => clock.now, settleMs: 200 });
  const install = (args: MarketChoice, caller = "agent:eris") => {
    const run = specs.get("desk.market.install")?.run as
      | ((a: unknown, f: { caller: string }) => unknown)
      | undefined;
    if (!run) throw new Error("desk.market.install is not defined");
    return run(args, { caller });
  };
  /** The installed app registers its commands, as its page does once it mounts. */
  const register = (...infos: CommandInfo[]) => {
    registered.push(...infos);
    for (const listener of listeners) listener();
  };
  return { install, register, clock, stored };
}

const CLOCK: MarketChoice = { kind: "app", id: "market.world-clock" };

it("answers the new app's commands once they register, for Eris to run in the same turn", async () => {
  const review = vi.fn(async () => ({ id: CLOCK.id, installed: true }));
  const { install, register } = tools(review);
  const answer = install(CLOCK) as Promise<unknown>;
  await Promise.resolve();
  setTimeout(() =>
    register(
      { id: "market.world-clock.time", title: "Time in a place", provider: CLOCK.id, keywords: [] },
      { id: "desk.palette.open", title: "Palette", provider: "desk", keywords: [] },
    ),
  );
  await expect(answer).resolves.toEqual({
    id: CLOCK.id,
    installed: true,
    commands: [{ id: "market.world-clock.time", title: "Time in a place" }],
  });
  expect(review).toHaveBeenCalledWith(CLOCK);
});

it("answers without commands when none register in time", async () => {
  const { install } = tools(async () => ({ id: CLOCK.id, installed: true }));
  await expect(install(CLOCK)).resolves.toEqual({ id: CLOCK.id, installed: true, commands: [] });
});

it("does not offer an app again on the day the person cancelled it", async () => {
  const review = vi
    .fn()
    .mockRejectedValueOnce(new CommandError("cancelled", "Market installation was cancelled"))
    .mockResolvedValue({ id: CLOCK.id, installed: true });
  const { install, clock } = tools(review);
  await expect(install(CLOCK)).rejects.toThrow(/cancelled/);
  await expect(install(CLOCK)).rejects.toThrow(/declined market.world-clock today/);
  expect(review).toHaveBeenCalledTimes(1);

  clock.now = new Date("2026-12-20T09:00:00");
  await expect(install(CLOCK)).resolves.toMatchObject({ installed: true });
  expect(review).toHaveBeenCalledTimes(2);
});

it("never opens the review for a routine", async () => {
  const review = vi.fn();
  const { install } = tools(review);
  await expect(install(CLOCK, "routine:morning")).rejects.toThrow(/while the person is here/);
  expect(review).not.toHaveBeenCalled();
});
