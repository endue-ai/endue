// The desk counts each call the person answers through Eris, in words or by its number (ADR 0621,
// ADR 0666), so "approvals in words" has numbers to read.
import { afterEach, describe, expect, it, vi } from "vitest";
import { loadMetrics } from "../metrics/count";
import { localDay } from "../metrics/tally";
import { askDesk, settle } from "./ask-desk-test";
import { answerAsk } from "./ask-mount";
import { type Ask, asksFor, LATER_MS } from "./asks";

const ask = (id: string, more: Partial<Ask> = {}): Ask => ({
  id,
  kind: "approval",
  line: `Shall Codex do ${id}?`,
  tier: 2,
  yes: vi.fn(),
  no: vi.fn(),
  ...more,
});

let offs: (() => void)[] = [];
afterEach(() => {
  for (const off of offs) off();
  offs = [];
});
const desk = (settings: Record<string, unknown> = {}) => {
  const d = askDesk({ storage: true, random: 0.32, settings });
  offs.push(d.off);
  return d;
};
const counted = async (d: ReturnType<typeof desk>) => {
  await settle(d);
  const tally = await loadMetrics(d.ctx);
  const days = [localDay(d.ctx.wall())];
  return {
    words: tally.sum(["approval.words"], days),
    number: tally.sum(["approval.number"], days),
  };
};
const answer = async (d: ReturnType<typeof desk>, line: string) => {
  await answerAsk(d.ctx, line);
  await settle(d);
};

describe("counting approvals answered through Eris", () => {
  it("counts a yes, a no and for-this-conversation in words, and a tier 3 yes by its number", async () => {
    const d = desk();
    const asks = asksFor(d.store);
    asks.add(ask("a"));
    asks.add(ask("b"));
    asks.add(ask("c", { conversation: vi.fn() }));
    asks.add(ask("send", { tier: 3 }));
    await answer(d, "yes");
    await answer(d, "no");
    await answer(d, "for this conversation");
    await answer(d, "yes"); // a tier 3 call asks again for its number
    await answer(d, "38");
    expect(await counted(d)).toEqual({ words: 3, number: 1 });
  });

  it("counts each call that all of them answers", async () => {
    const d = desk();
    const asks = asksFor(d.store);
    for (const id of ["a", "b", "c"]) asks.add(ask(id));
    await answer(d, "all of them");
    expect(await counted(d)).toEqual({ words: 3, number: 0 });
  });

  it("counts nothing for an unclear line, later or a task's reply, and a held routine call's yes", async () => {
    const d = desk();
    const asks = asksFor(d.store);
    asks.add(ask("held:r", { kind: "held" }));
    await answer(d, "maybe");
    await answer(d, "later");
    const input = ask("input:t", { kind: "input", reply: vi.fn() });
    asks.add(input);
    await answer(d, "use the blue one");
    expect(input.reply).toHaveBeenCalledWith("use the blue one");
    expect(await counted(d)).toEqual({ words: 0, number: 0 });
    d.advance(LATER_MS);
    d.input(); // the person is back at the desk: the held call is asked again
    expect(asks.asked()?.ask.id).toBe("held:r");
    await answer(d, "yes");
    expect(await counted(d)).toEqual({ words: 1, number: 0 });
  });

  it("counts nothing with the counters off", async () => {
    const d = desk({ "desk.eris.metrics": false });
    asksFor(d.store).add(ask("a"));
    await answer(d, "yes");
    expect(await counted(d)).toEqual({ words: 0, number: 0 });
  });
});
