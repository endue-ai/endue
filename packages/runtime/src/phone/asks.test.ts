// Acceptance tests of #1311 (ADR 0646): her questions go to the phone, a tier 3 one with a number of
// its own; that number typed on the phone approves what cannot be taken back and a word never does;
// "at the desk" leaves it for the desk; a tier 2 question takes the spoken answers of ADR 0623.
import type { BridgeEvent, Language } from "@endue-ai/bridge";
import { afterEach, describe, expect, it, vi } from "vitest";
import { type Ask, Asks } from "../eris/asks";
import { mountPhoneAsks } from "./asks";

const ask = (id: string, more: Partial<Ask> = {}): Ask => ({
  id,
  kind: "approval",
  line: `Shall Codex do ${id}?`,
  tier: 2,
  yes: vi.fn(),
  no: vi.fn(),
  ...more,
});

type Call = { method: string; params: Record<string, unknown> };
type Published = { id: string; line: string; tier: number; code?: number };

let offs: (() => void)[] = [];
afterEach(() => {
  for (const off of offs) off();
  offs = [];
});

/** The desk's queue, a core that records what the runtime sends and lets a phone say a line. */
function phone(numbers: number[] = [0.5], lang: Language = "en") {
  const asks = new Asks();
  const calls: Call[] = [];
  const listeners = new Set<(event: BridgeEvent) => void>();
  const core = {
    call: ((method: string, params: Record<string, unknown>) => {
      calls.push({ method, params });
      return Promise.resolve(method === "phone.asks" ? { open: 1 } : {});
    }) as never,
    onEvent: (listener: (event: BridgeEvent) => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
  let at = 0;
  const random = () => numbers[at++ % numbers.length] as number;
  offs.push(mountPhoneAsks(asks, core, { lang: () => lang, now: () => 1_000, random }));
  let n = 0;
  const published = () =>
    calls.filter((c) => c.method === "phone.asks").at(-1)?.params.items as Published[];
  /** The phone says `text`; what the runtime answered with phone.lineTaken. */
  const say = async (text: string) => {
    const lineId = `l${++n}`;
    const event = { event: "phone.line", data: { deviceId: "p1", lineId, text } } as BridgeEvent;
    for (const listener of listeners) listener(event);
    await new Promise((resolve) => setTimeout(resolve, 0));
    return calls.find((c) => c.method === "phone.lineTaken" && c.params.lineId === lineId)
      ?.params as { taken: boolean; reply?: string } | undefined;
  };
  return { asks, calls, published, say };
}

describe("her questions on the phone", () => {
  it("the questions go to the phone, a tier 3 one with a number of its own", () => {
    // The desk's number comes first (0.4 → 46); the phone's draw meets it once and draws again.
    const p = phone([0.4, 0.4, 0.7]);
    expect(p.published()).toEqual([]);
    const send = ask("approval:a7", { tier: 3, line: "I'm about to email the team." });
    p.asks.add(ask("held:r1", { kind: "held", line: "Move the standup?" }));
    p.asks.add(send);
    const desk = p.asks.put(send, () => 0.4);
    expect(desk).toBe(46);
    p.asks.add({ ...send });
    const items = p.published();
    expect(items.map((i) => [i.id, i.tier])).toEqual([
      ["held:r1", 2],
      ["approval:a7", 3],
    ]);
    expect(items[0]?.code).toBeUndefined();
    expect(items[1]?.code).toBeGreaterThanOrEqual(10);
    expect(items[1]?.code).toBeLessThanOrEqual(99);
    expect(items[1]?.code).not.toBe(desk);
    expect(items[1]?.line).toBe("I'm about to email the team.");
    // Answered elsewhere: off the phone too.
    p.asks.drop("held:r1");
    p.asks.drop("approval:a7");
    expect(p.published()).toEqual([]);
  });

  it("a number typed on the phone approves what cannot be taken back; a word never does", async () => {
    const p = phone([0.5]);
    const send = ask("approval:a7", { tier: 3 });
    p.asks.add(send);
    const code = p.published()[0]?.code as number;
    for (const word of ["응", "yes", "ok", String(code === 99 ? 98 : code + 1)]) {
      const taken = await p.say(word);
      expect(taken?.taken, word).toBe(true);
      expect(taken?.reply, word).toContain(String(code));
    }
    expect(send.yes).not.toHaveBeenCalled();
    expect(p.asks.has("approval:a7")).toBe(true);
    const taken = await p.say(String(code));
    expect(taken).toEqual({ lineId: "l5", taken: true, reply: "Done." });
    expect(send.yes).toHaveBeenCalledOnce();
    expect(p.asks.has("approval:a7")).toBe(false);
    expect(p.published()).toEqual([]);
  });

  it("at the desk leaves it for the desk", async () => {
    const phrases = [
      "책상에서",
      "at the desk",
      "デスクで",
      "在桌前",
      "au bureau",
      "am Schreibtisch",
    ];
    for (const phrase of phrases) {
      const p = phone();
      const send = ask("approval:a7", { tier: 3 });
      p.asks.add(send);
      const taken = await p.say(phrase);
      expect(taken?.taken, phrase).toBe(true);
      expect(send.yes).not.toHaveBeenCalled();
      expect(send.no).not.toHaveBeenCalled();
      expect(p.asks.has("approval:a7"), phrase).toBe(true);
      expect(p.published(), phrase).toEqual([]);
      // Asked again as something new, it comes back.
      p.asks.add({ ...send, line: "Still email the team?" });
      expect(p.published().map((i) => i.id)).toEqual(["approval:a7"]);
    }
  });

  it("a tier 2 question takes the spoken answers", async () => {
    const p = phone([0.5], "ko");
    const once = ask("held:r1", { kind: "held" });
    const talk = ask("approval:b2", { conversation: vi.fn() });
    const no = ask("approval:c3");
    const later = ask("approval:d4");
    for (const a of [once, talk, no, later]) p.asks.add(a);

    expect(await p.say("응")).toMatchObject({ taken: true });
    expect(once.yes).toHaveBeenCalledOnce();
    expect(await p.say("이번 대화 동안은 계속")).toMatchObject({ taken: true });
    expect(talk.conversation).toHaveBeenCalledOnce();
    expect(talk.yes).not.toHaveBeenCalled();
    expect(await p.say("아니")).toMatchObject({ taken: true });
    expect(no.no).toHaveBeenCalledOnce();
    expect(await p.say("나중에")).toMatchObject({ taken: true });
    expect(later.yes).not.toHaveBeenCalled();
    expect(p.asks.has("approval:d4")).toBe(true);
    expect(p.published()).toEqual([]);

    // A line that is no answer is not taken, and goes on to Eris.
    p.asks.add(ask("approval:e5"));
    expect(await p.say("오늘 날씨 어때?")).toEqual({ lineId: "l5", taken: false });
  });
});
