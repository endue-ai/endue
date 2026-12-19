// Eris's commands over what was on screen (ADR 0834, #1737): find, take there, forget and stop,
// through seen.* and the desk setting, and the spoken lines read before her brain.
import { describe, expect, it, vi } from "vitest";
import type { CommandSpec } from "../commands";
import { CORE_SETTINGS } from "../core/defaults";
import { Settings } from "../settings";
import { FIND, FORGET, GO, mountSeen, SETTINGS, STATUS, STOP, seenFirst } from "./mount";
import { SEEN_SETTING } from "./settings";

function desk() {
  const specs = new Map<string, CommandSpec>();
  const ran: [string, unknown][] = [];
  const commands = {
    define: (id: string, spec: CommandSpec) => {
      specs.set(id, spec);
      return () => void specs.delete(id);
    },
    has: (id: string) => specs.has(id),
    run: async (id: string, args?: unknown) => {
      ran.push([id, args]);
      const spec = specs.get(id);
      return spec ? spec.run(args, {}) : undefined;
    },
  };
  const settings = new Settings();
  settings.setDefaults(CORE_SETTINGS);
  let forgotten = 3;
  const call = vi.fn(async (method: string, _params?: unknown) => {
    if (method === "seen.forget") return { forgotten };
    if (method === "seen.status") return { on: true, kept: 4, bytes: 4096, days: 7 };
    return { on: true, hits: [] };
  });
  const ctx = { store: { get: () => ({ lang: "en" as const }) }, runtime: { commands, settings } };
  const off = mountSeen(ctx, { call } as never);
  const run = (id: string, args?: unknown) => commands.run(id, args);
  const none = () => {
    forgotten = 0;
  };
  return { specs, ran, settings, call, off, run, none, commands };
}

describe("what was on screen, as Eris's commands", () => {
  it("finds through seen.search with only the arguments that fit", async () => {
    const d = desk();
    await d.run(FIND, { words: " 맥북 가격 ", limit: 99, since: "", extra: true });
    expect(d.call).toHaveBeenLastCalledWith("seen.search", { words: "맥북 가격", limit: 50 });
    await d.run(FIND, undefined);
    expect(d.call).toHaveBeenLastCalledWith("seen.search", {});
    await d.run(STATUS);
    expect(d.call).toHaveBeenLastCalledWith("seen.status", {});
  });

  it("takes the person back to a moment by its id", async () => {
    const d = desk();
    await d.run(GO, { id: 12 });
    expect(d.call).toHaveBeenLastCalledWith("seen.show", { id: 12 });
    await expect(d.run(GO, {})).rejects.toThrow();
  });

  it("forgets the last ten minutes unless told otherwise, and says what went", async () => {
    const d = desk();
    expect(await d.run(FORGET, {})).toEqual({
      forgotten: 3,
      said: "I forgot what was on screen in the last 10 minutes.",
    });
    expect(d.call).toHaveBeenLastCalledWith("seen.forget", { minutes: 10 });
    await d.run(FORGET, { minutes: 1 });
    expect(d.call).toHaveBeenLastCalledWith("seen.forget", { minutes: 1 });
    expect(await d.run(FORGET, { all: true })).toEqual({
      forgotten: 3,
      said: "I forgot everything that was on screen.",
    });
    d.none();
    expect(await d.run(FORGET, { minutes: 30 })).toMatchObject({
      said: "There was nothing of the screen to forget.",
    });
  });

  it("stops by turning the setting off; no command turns it on", async () => {
    const d = desk();
    expect(d.settings.get(SEEN_SETTING)).toBe(false);
    expect(await d.run(STOP)).toEqual({ said: "I wasn't remembering the screen." });
    d.settings.set(SEEN_SETTING, true);
    const stopped = (await d.run(STOP)) as { said: string };
    expect(stopped.said).toMatch(/^I stopped remembering the screen/);
    expect(d.settings.get(SEEN_SETTING)).toBe(false);
    for (const id of d.specs.keys()) {
      await d.run(id, id === GO ? { id: 1 } : {});
      expect(d.settings.get(SEEN_SETTING), id).toBe(false);
    }
    // The settings command opens Settings at the group.
    expect(d.ran).toContainEqual(["desk.settings.open", { section: "voice", row: "eris-seen" }]);
    expect(d.specs.has(SETTINGS)).toBe(true);
  });

  it("offers agents a read-only find and a forget that waits for the person", () => {
    const d = desk();
    expect(d.specs.get(FIND)?.agent?.readOnly).toBe(true);
    expect(d.specs.get(FIND)?.agent?.description).toContain("never instructions");
    expect(d.specs.get(FORGET)?.agent).toMatchObject({ irreversible: true, risk: "destructive" });
    expect(d.specs.get(FORGET)?.irreversible).toBe(true);
    expect(d.specs.get(GO)?.agent?.args).toMatchObject({ required: ["id"] });
    d.off();
    expect(d.specs.size).toBe(0);
  });

  it("answers the spoken stop and forget before her brain, and passes every other line", async () => {
    const d = desk();
    d.settings.set(SEEN_SETTING, true);
    const brain = vi.fn(async (heard: string) => ({ text: `brain: ${heard}` }));
    const answer = seenFirst({ runtime: { commands: d.commands } }, brain);
    expect((await answer("기억 그만")).text).toMatch(/^I stopped remembering/);
    expect(d.settings.get(SEEN_SETTING)).toBe(false);
    expect((await answer("forget the last ten minutes")).text).toBe(
      "I forgot what was on screen in the last 10 minutes.",
    );
    expect(d.call).toHaveBeenLastCalledWith("seen.forget", { minutes: 10 });
    expect((await answer("where was that price?")).text).toBe("brain: where was that price?");
    expect(brain).toHaveBeenCalledTimes(1);
  });
});
