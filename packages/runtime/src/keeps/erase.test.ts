// Erasing what Eris keeps: one store through its own forget, everything only after the number
// she shows (ADR 0667, #1320).
import { describe, expect, it } from "vitest";
import { asksFor } from "../eris/asks";
import { METRICS_KEY } from "../metrics/tally";
import { askEraseAll, askingAll, ERASE_ALL, eraseKeep } from "./erase";
import { fakeDesk } from "./fixtures";
import { readKeep } from "./read";
import { type Keep, keepOf } from "./registry";

const keep = (id: string): Keep => {
  const found = keepOf(id);
  if (!found) throw new Error(id);
  return found;
};

describe("erasing one store", () => {
  it("calls each store's own forget", async () => {
    const d = fakeDesk();
    await eraseKeep(d.ctx, d.core, keep("facts"));
    expect(d.call).toHaveBeenCalledWith("memory.forget", {
      all: true,
      kind: "fact",
      scope: { permission: "memory:write" },
    });
    // The conversation she goes on in refuses; the others still go.
    await eraseKeep(d.ctx, d.core, keep("conversations"));
    expect(d.conversations.map((c) => c.conversationId)).toEqual(["c1"]);
    await d.ctx.bridge.storage.set("desk.eris.delegation-runs", { t1: "run" });
    await eraseKeep(d.ctx, d.core, keep("delegations"));
    expect(d.call).toHaveBeenCalledWith("brain.delegations.clear", {
      scope: { permission: "brain:converse" },
    });
    expect(d.kept.get("desk.eris.delegation-runs")).toBeNull();
    await eraseKeep(d.ctx, d.core, keep("phones"));
    expect(d.call).toHaveBeenCalledWith("phone.unpair", { deviceId: "p1" });
    await eraseKeep(d.ctx, d.core, keep("messenger"));
    expect((await readKeep(d.ctx, d.core, keep("messenger"))).count).toBe(0);
    await eraseKeep(d.ctx, d.core, keep("friends"));
    expect(d.call).toHaveBeenCalledWith("friends.turnOff", { forget: true });
    expect((await readKeep(d.ctx, d.core, keep("friends"))).count).toBe(0);
    await eraseKeep(d.ctx, d.core, keep("timing"));
    expect(d.call).toHaveBeenCalledWith("attention.forget", {});
    expect((await readKeep(d.ctx, d.core, keep("timing"))).count).toBe(0);
    d.settings.set("endue.shortcuts.chosen", [{ id: "a" }]);
    await eraseKeep(d.ctx, d.core, keep("shortcuts"));
    expect(d.settings.get("endue.shortcuts.chosen")).toEqual([]);
    d.settings.set("desk.eris.words", ["endue"]);
    await eraseKeep(d.ctx, d.core, keep("words"));
    expect(d.settings.get("desk.eris.words")).toEqual([]);
    await eraseKeep(d.ctx, d.core, keep("lessons"));
    expect(d.call).toHaveBeenCalledWith("memory.lessons.forget", {
      all: true,
      scope: { permission: "memory:write" },
    });
    expect(d.lessons).toEqual([]);
  });

  it("forgets her name and turns Listening off until she learns it again", async () => {
    const d = fakeDesk();
    d.ctx.store.set({ listening: true });
    await eraseKeep(d.ctx, d.core, keep("wake"));
    expect(d.ctx.bridge.audio?.wake?.forget).toHaveBeenCalledOnce();
    expect(d.ctx.store.get().listening).toBe(false);
    expect((await readKeep(d.ctx, d.core, keep("wake"))).count).toBe(0);
  });

  it("forgets the person's voice, which turns the voice check off (ADR 0613)", async () => {
    const d = fakeDesk();
    await eraseKeep(d.ctx, d.core, keep("voice"));
    expect(d.ctx.bridge.audio?.speaker?.forget).toHaveBeenCalledOnce();
    expect((await readKeep(d.ctx, d.core, keep("voice"))).count).toBe(0);
  });

  it("holds a store a module keeps in memory until the desk restarts", async () => {
    const d = fakeDesk();
    await d.ctx.bridge.storage.set("eris-feed", { items: [1] });
    await eraseKeep(d.ctx, d.core, keep("feed"));
    expect(d.kept.get("eris-feed")).toBeNull();
    expect(d.kept.get("eris-feed-counts")).toBeNull();
    // The feed saving its old copy back is not written.
    await d.ctx.bridge.storage.set("eris-feed", { items: [1] });
    expect(d.kept.get("eris-feed")).toBeNull();
    expect(await readKeep(d.ctx, d.core, keep("feed"))).toEqual({
      id: "feed",
      bytes: 0,
      restart: true,
    });
  });

  it("erases the quality counts at once", async () => {
    const d = fakeDesk();
    await d.ctx.bridge.storage.set(METRICS_KEY, { version: 1, days: { "2026-12-12": {} } });
    await eraseKeep(d.ctx, d.core, keep("metrics"));
    expect(d.kept.get(METRICS_KEY)).toEqual({ version: 1, days: {} });
    expect((await readKeep(d.ctx, d.core, keep("metrics"))).restart).toBeUndefined();
  });
});

describe("erasing everything", () => {
  const asked = (d: ReturnType<typeof fakeDesk>) => {
    askEraseAll(d.ctx, d.core);
    const asks = asksFor(d.ctx.store);
    const ask = asks.next(0);
    if (!ask) throw new Error("no question");
    const code = asks.put(ask, () => 0.37) ?? 0;
    return { asks, ask, code };
  };

  it("is a tier 3 question Eris asks, and the number shown erases every store", async () => {
    const d = fakeDesk();
    const { asks, ask, code } = asked(d);
    expect(ask).toMatchObject({ id: ERASE_ALL, tier: 3, urgent: true });
    expect(askingAll(d.ctx.store)).toEqual({ waiting: true, code });
    // A plain yes is not enough, nor a wrong number.
    expect(asks.take("응", "ko", 0)?.kind).toBe("again");
    expect(asks.take(String(code === 99 ? 98 : code + 1), "ko", 0)?.kind).toBe("again");
    expect(d.call).not.toHaveBeenCalledWith("memory.forget", expect.anything());
    const taken = asks.take(String(code), "ko", 0);
    expect(taken?.kind).toBe("yes");
    await taken?.ask.yes?.();
    expect(d.facts).toEqual([]);
    expect(d.lessons).toEqual([]);
    expect(d.call).toHaveBeenCalledWith("phone.unpair", { deviceId: "p1" });
    expect(d.said.at(-1)).toContain("전부 지웠어요");
    expect(askingAll(d.ctx.store)).toEqual({ waiting: false });
  });

  it("a no erases nothing", async () => {
    const d = fakeDesk();
    const { asks } = asked(d);
    const taken = asks.take("아니", "ko", 0);
    expect(taken?.kind).toBe("no");
    await taken?.ask.no?.();
    expect(d.facts).toHaveLength(3);
    expect(askingAll(d.ctx.store).waiting).toBe(false);
  });
});
