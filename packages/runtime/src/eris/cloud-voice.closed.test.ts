// ADR 0919: endue AI answers "closed" (its 503 VOICE_LISTEN_TTS_UNAVAILABLE) for a sentence its
// voice failed as for voice that is off. A closed sentence is asked once more; one still closed
// after a sentence of the answer spoke is soul text and she goes on; endue AI rests only when the
// answer's first sentence is closed twice. The odd cases: closed once then voiced, closed in the
// middle every time, closed from the start, a streamed answer, the record of how it ended.
import { describe, expect, it, vi } from "vitest";
import { type CloudSpoken, type CloudVoiceHost, cloudVoices } from "./cloud-voice";

/** endue AI whose sentences answer as `answer` says, with the order they were asked in. */
function cloud(answer: (text: string, seq: number) => Promise<CloudSpoken>) {
  const asked: { seq: number }[] = [];
  const host: CloudVoiceHost = {
    ready: vi.fn(async () => true),
    dictate: vi.fn(async () => ({ ok: true as const, text: "" })),
    speech: vi.fn((text: string, _lang: string, seq: number) => {
      asked.push({ seq });
      return answer(text, seq);
    }),
  };
  return { host, asked };
}

describe("a sentence endue AI says is closed", () => {
  it("a sentence endue AI says it cannot voice mid-answer is asked again, and the answer goes on", async () => {
    // ADR 0919: endue AI answers "closed" for a sentence its voice failed as for voice that is off.
    let failures = 1;
    const { host, asked } = cloud(async (_text, seq) => {
      if (seq === 1 && failures-- > 0) return { ok: false, reason: "closed" as const };
      return { ok: true, format: "mp3", data: `clip-${seq}` };
    });
    const played: string[] = [];
    const voices = cloudVoices({
      host,
      on: () => true,
      wait: async () => {},
      play: (_format, data) => {
        played.push(data);
        return { done: Promise.resolve(), stop: () => {} };
      },
    });
    await voices.reply("One. Two. Three.", "en")?.done;
    expect(played).toEqual(["clip-0", "clip-1", "clip-2"]);
    expect(asked.map((a) => a.seq)).toEqual([0, 1, 2, 1]);
    expect(voices.resting()).toBe(false);
  });

  it("closed again after a sentence spoke, that sentence is text and she goes on, with no rest", async () => {
    const { host, asked } = cloud(async (_text, seq) =>
      seq === 1 ? { ok: false, reason: "closed" as const } : { ok: true, format: "mp3", data: "a" },
    );
    const play = vi.fn(() => ({ done: Promise.resolve(), stop: () => {} }));
    const ended: unknown[] = [];
    const voices = cloudVoices({
      host,
      on: () => true,
      play,
      now: () => 0,
      wait: async () => {},
      ended: (ending) => ended.push(ending),
    });
    const reply = voices.reply("One. Two. Three. Four.", "en");
    const begins: [number, boolean][] = [];
    reply?.onBegin?.((i, _text, exact) => begins.push([i, exact]));
    await reply?.done;
    expect(begins).toEqual([
      [0, true],
      [1, false],
      [2, true],
      [3, true],
    ]);
    expect(asked.map((a) => a.seq)).toEqual([0, 1, 2, 1, 3]);
    expect(voices.resting()).toBe(false);
    expect(voices.reply("Five.", "en")).not.toBeNull();
    expect(ended).toEqual([
      expect.objectContaining({ sentences: 4, voiced: 3, unsaid: { closed: 1 }, ended: "done" }),
    ]);
  });

  it("closed twice before anything of the answer spoke, endue AI rests as before", async () => {
    let at = 0;
    const { host, asked } = cloud(async () => ({ ok: false, reason: "closed" as const }));
    const voices = cloudVoices({ host, on: () => true, now: () => at, wait: async () => {} });
    await voices.reply("One. Two.", "en")?.done;
    expect(asked.map((a) => a.seq)).toEqual([0, 1, 0]);
    expect(voices.resting()).toBe(true);
    expect(voices.reply("Three.", "en")).toBeNull();
    at = 60_001;
    expect(voices.reply("Four.", "en")).not.toBeNull();
  });
});
