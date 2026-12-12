// The one place a line stops before it reaches Eris (ADR 0622): her waiting question first, then
// her waiting offer, then a protocol's phrase, a teaching, and "<routine name> 실행"; else nothing.
import { afterEach, describe, expect, it, vi } from "vitest";
import { askDesk, settle } from "./ask-desk-test";
import { asksFor } from "./asks";
import { takeLine } from "./line-hooks";
import { useLines } from "./lines";
import { offersFor } from "./offer";
import { mountProtocols } from "./protocol-run";
import { PROTOCOLS } from "./protocols";

let offs: (() => void)[] = [];
afterEach(() => {
  for (const off of offs) off();
  offs = [];
});

async function hookDesk() {
  const d = askDesk({
    routines: [{ id: "r-am", name: "Morning" }],
    settings: {
      [PROTOCOLS]: [
        { phrase: "yes", steps: [{ kind: "line", text: "open Mail" }] },
        { phrase: "work mode", steps: [{ kind: "line", text: "open Terminal" }] },
      ],
    },
  });
  const lines: string[] = [];
  offs.push(
    d.off,
    useLines(d.store, async (text) => {
      lines.push(text);
      return { text: "ok" };
    }),
    mountProtocols(d.ctx, d.core as never),
  );
  await settle(d);
  return { ...d, lines };
}

describe("where a line stops", () => {
  it("goes to her waiting question before anything else", async () => {
    const d = await hookDesk();
    const yes = vi.fn();
    asksFor(d.store).add({
      id: "a",
      kind: "approval",
      line: "Shall Codex go?",
      tier: 2,
      yes,
      no: vi.fn(),
    });
    await expect(takeLine(d.ctx, "yes")).resolves.toBe("Done, going ahead.");
    expect(yes).toHaveBeenCalledOnce();
    expect(d.lines).toEqual([]);
  });

  it("then to her waiting offer", async () => {
    const d = await hookDesk();
    const yes = vi.fn();
    offersFor(d.store).ask({ id: "o", until: d.ctx.wall() + 60_000, yes });
    await takeLine(d.ctx, "yes");
    expect(yes).toHaveBeenCalledOnce();
    expect(d.lines).toEqual([]);
  });

  it("then a protocol's phrase, a teaching, a routine's name; else nothing", async () => {
    const d = await hookDesk();
    await expect(takeLine(d.ctx, "work mode")).resolves.toBe("Starting work mode (0/1).");
    await settle(d);
    expect(d.lines).toEqual(["open Terminal"]);
    await expect(takeLine(d.ctx, "When I say focus, open Music")).resolves.toBe("");
    await expect(takeLine(d.ctx, "no")).resolves.toBe("All right, I won’t remember it.");
    expect(takeLine(d.ctx, "what time is it")).toBeUndefined();
  });
});
