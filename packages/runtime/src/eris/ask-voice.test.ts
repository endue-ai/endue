// The voice check on a spoken approval (ADR 0613): while a voice is learned, a tier 3 number said
// aloud goes ahead only in that voice; any doubt asks for it typed, and nothing else is checked.
import { afterEach, describe, expect, it, vi } from "vitest";
import { askDesk } from "./ask-desk-test";
import { answerAsk } from "./ask-mount";
import { type Ask, asksFor } from "./asks";
import type { VoicePrint } from "./voice-print";

const TYPE = "I couldn’t confirm it’s your voice. Type the number on the screen to go ahead.";
const DONE = "Done, going ahead.";

const ask = (id: string, more: Partial<Ask> = {}): Ask => ({
  id,
  kind: "approval",
  line: `Shall Codex do ${id}?`,
  tier: 3,
  yes: vi.fn(),
  no: vi.fn(),
  ...more,
});

let offs: (() => void)[] = [];
afterEach(() => {
  for (const off of offs) off();
  offs = [];
});

/** A desk whose core keeps `sayings` (or cannot read its store), with a voice print that answers
 * `same`. */
function desk(sayings: number | "unread", same: boolean | Error = true) {
  const d = askDesk({ random: 0.32 });
  offs.push(d.off);
  const base = d.call.getMockImplementation();
  d.call.mockImplementation(async (method: string, params?: unknown) => {
    if (method === "store.get" && (params as { key?: string }).key === "audio.speaker") {
      if (sayings === "unread") throw new Error("store is gone");
      return { value: sayings ? { model: "m", sayings: Array(sayings).fill("0.1 0.2") } : null };
    }
    return base?.(method, params);
  });
  const check = vi.fn(async (_samples: Int16Array) => {
    if (same instanceof Error) throw same;
    return { same, score: same ? 0.7 : 0.1 };
  });
  const print: VoicePrint = { learn: vi.fn(), check, forget: vi.fn() };
  (d.ctx.bridge as { audio?: unknown }).audio = { speaker: print };
  return { ...d, check };
}

const voice = (seconds = 1) => new Int16Array(16_000 * seconds);

describe("the voice check on a spoken number", () => {
  it("is off while no voice is learned: the spoken number goes ahead unchecked", async () => {
    const d = desk(0);
    const send = ask("send");
    asksFor(d.store).add(send);
    await expect(answerAsk(d.ctx, "38", { spoken: true, voice: voice() })).resolves.toBe(DONE);
    expect(send.yes).toHaveBeenCalledOnce();
    expect(d.check).not.toHaveBeenCalled();
  });

  it("lets the number through in the learned voice", async () => {
    const d = desk(3, true);
    const send = ask("send");
    asksFor(d.store).add(send);
    const line = voice();
    await expect(answerAsk(d.ctx, "38", { spoken: true, voice: line })).resolves.toBe(DONE);
    expect(d.check).toHaveBeenCalledWith(line);
    expect(send.yes).toHaveBeenCalledOnce();
  });

  it("asks for it typed in another voice, then takes the typed number", async () => {
    const d = desk(3, false);
    const send = ask("send");
    asksFor(d.store).add(send);
    await expect(answerAsk(d.ctx, "38", { spoken: true, voice: voice() })).resolves.toBe(TYPE);
    expect(send.yes).not.toHaveBeenCalled();
    expect(asksFor(d.store).asked()?.ask.id).toBe("send");
    await expect(answerAsk(d.ctx, "38")).resolves.toBe(DONE);
    expect(send.yes).toHaveBeenCalledOnce();
    expect(d.check).toHaveBeenCalledOnce();
  });

  it("fails closed: no audio, too little, a failed check, an unread store", async () => {
    const cases: [ReturnType<typeof desk>, Int16Array | undefined][] = [
      [desk(3), undefined],
      [desk(3), new Int16Array(3_200)],
      [desk(3, new Error("model is gone")), voice()],
      [desk("unread"), undefined],
    ];
    for (const [d, line] of cases) {
      const send = ask("send");
      asksFor(d.store).add(send);
      await expect(answerAsk(d.ctx, "38", { spoken: true, voice: line })).resolves.toBe(TYPE);
      expect(send.yes).not.toHaveBeenCalled();
    }
  });

  it("never checks a spoken no, a wrong number, a typed answer or a tier 2 yes", async () => {
    const d = desk(3, false);
    const first = ask("a");
    asksFor(d.store).add(first);
    await expect(answerAsk(d.ctx, "12", { spoken: true, voice: voice() })).resolves.toBe(
      "That isn’t the number. Say the one on the screen.",
    );
    await expect(answerAsk(d.ctx, "no", { spoken: true, voice: voice() })).resolves.toBe(
      "All right, I won’t.",
    );
    expect(first.no).toHaveBeenCalledOnce();

    const plain = desk(3, false);
    const second = ask("b", { tier: 2 });
    asksFor(plain.store).add(second);
    await expect(answerAsk(plain.ctx, "yes", { spoken: true, voice: voice() })).resolves.toBe(DONE);
    expect(second.yes).toHaveBeenCalledOnce();
    expect(d.check).not.toHaveBeenCalled();
    expect(plain.check).not.toHaveBeenCalled();
  });
});
