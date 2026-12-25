import { describe, expect, it, vi } from "vitest";
import type { CutTurn } from "../bridge/types";
import type { ShellCtx } from "../shell/context";
import { emptyState, Store } from "../shell/state";
import { tellCutTurn } from "./cut-turn";

function desk(cut: CutTurn | null, storage = new Map<string, unknown>()) {
  const notify = vi.fn();
  const ctx = {
    store: new Store(emptyState("en")),
    bridge: {
      brain: { kept: { cutTurn: async () => cut } },
      storage: {
        get: async (key: string) => storage.get(key),
        set: async (key: string, value: unknown) => void storage.set(key, value),
      },
    },
    runtime: { notify },
  } as unknown as ShellCtx;
  return { ctx, notify, storage };
}

describe("a turn a stopped desk cut short", () => {
  const cut = { turnId: "t9", asked: "check my mail", done: ["Latest mail"] };

  it("is said once by Eris: what it was, what it had done and what it had not", async () => {
    const first = desk(cut);
    await tellCutTurn(first.ctx);
    expect(first.notify).toHaveBeenCalledTimes(1);
    const { body, level } = first.notify.mock.calls[0]?.[0] ?? {};
    expect(level).toBe("warning");
    expect(body).toContain("check my mail");
    expect(body).toContain("Latest mail");
    expect(body).toContain("had not finished");

    const next = desk(cut, first.storage);
    await tellCutTurn(next.ctx);
    expect(next.notify).not.toHaveBeenCalled();
  });

  it("says nothing when the last turn ended", async () => {
    const d = desk(null);
    await tellCutTurn(d.ctx);
    expect(d.notify).not.toHaveBeenCalled();
  });
});
