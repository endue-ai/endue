// A sentence whose audio is slow shows as soul text first: once the person has waited
// `SOUL_FIRST_MS` for it, its words show, and her voice still says it when the audio comes, the
// soul text then set to the voice. A sentence whose audio comes sooner shows once, with the voice.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cloudLangs } from "./cloud-langs";
import {
  type CloudSpoken,
  type CloudVoiceHost,
  cloudVoices,
  SOUL_FIRST_MS,
  SPEECH_DEADLINE_MS,
} from "./cloud-voice";
import { msPerChar } from "./mouth";
import type { Speech } from "./talk-types";

const CLIP_MS = 800;
const CLIP = { ok: true, format: "mp3", data: "c" } as const;

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(0);
});
afterEach(() => vi.useRealTimers());

/** endue AI answering sentence `seq` with `answers[seq]` after its delay. */
function host(answers: [ms: number, spoken: CloudSpoken | null][]) {
  let call = 0;
  return {
    ready: vi.fn(async () => true),
    dictate: vi.fn(async () => ({ ok: true, text: "" }) as const),
    speech: vi.fn(
      (text: string) =>
        new Promise<CloudSpoken>((resolve) => {
          const [ms, spoken] = answers[call++] ?? [0, CLIP];
          // `null`: endue AI never answers; the deadline does. A clip carries its sentence.
          const answer = spoken === CLIP ? { ...CLIP, data: text } : spoken;
          if (answer) setTimeout(() => resolve(answer), ms);
        }),
    ),
  } satisfies CloudVoiceHost;
}

/** Her voice on `cloud`, each clip `CLIP_MS` long: what showed, began and played, and when. */
function her(cloud: CloudVoiceHost, text: string) {
  const played: { at: number; text: string }[] = [];
  const voices = cloudVoices({
    host: cloud,
    on: () => true,
    langs: cloudLangs(),
    play: (_format: string, said: string): Speech => {
      played.push({ at: Date.now(), text: said });
      return { done: new Promise((r) => setTimeout(r, CLIP_MS)), stop: () => {} };
    },
  });
  const reply = voices.reply(text, "ko");
  const begins: [index: number, exact: boolean, at: number][] = [];
  const shows: [index: number, at: number][] = [];
  reply?.onBegin?.((i, _t, exact) => begins.push([i, exact, Date.now()]));
  reply?.onShow?.((i) => shows.push([i, Date.now()]));
  return { reply, begins, shows, played };
}

describe("a slow sentence's soul text first", () => {
  it("shows its words after the wait, then her voice says it when the audio comes", async () => {
    const { reply, begins, shows, played } = her(
      host([[3000, CLIP]]),
      "내일은 아홉 시에 회의가 있어요.",
    );
    await vi.advanceTimersByTimeAsync(SOUL_FIRST_MS - 1);
    expect(shows).toEqual([]);
    await vi.advanceTimersByTimeAsync(1);
    expect(shows).toEqual([[0, SOUL_FIRST_MS]]);
    expect(begins).toEqual([]);
    await vi.advanceTimersByTimeAsync(3000 - SOUL_FIRST_MS + CLIP_MS);
    expect(begins).toEqual([[0, true, 3000]]);
    expect(played).toEqual([{ at: 3000, text: "내일은 아홉 시에 회의가 있어요." }]);
    await reply?.done;
  });

  it("shows nothing early for audio that comes in time", async () => {
    const { begins, shows } = her(host([[500, CLIP]]), "네, 바로 할게요.");
    await vi.advanceTimersByTimeAsync(SOUL_FIRST_MS * 3);
    expect(shows).toEqual([]);
    expect(begins).toEqual([[0, true, 500]]);
  });

  it("is read to its end when the audio never comes, and the next one waits for that", async () => {
    // One piece: short enough that her first sentence is not cut where a clause ends.
    const first = "첫 문장은 소리가 오지 않아 글자로만 남아요.";
    const { reply, begins, shows, played } = her(
      host([
        [0, null],
        [100, CLIP],
      ]),
      `${first} 둘째예요.`,
    );
    await vi.advanceTimersByTimeAsync(SPEECH_DEADLINE_MS + 10_000);
    await reply?.done;
    expect(shows).toEqual([[0, SOUL_FIRST_MS]]);
    // No voice said it: it begins once, inexact, when its audio is given up on.
    expect(begins.filter(([i]) => i === 0)).toEqual([[0, false, SPEECH_DEADLINE_MS]]);
    // Read from when it showed, not from when its audio was given up on.
    const read = SOUL_FIRST_MS + first.length * msPerChar("ko");
    const next = begins.find(([i]) => i === 1);
    expect(next?.[1]).toBe(true);
    expect(next?.[2]).toBeGreaterThanOrEqual(Math.max(read, SPEECH_DEADLINE_MS));
    expect(next?.[2]).toBeLessThan(SPEECH_DEADLINE_MS + first.length * msPerChar("ko"));
    expect(played.map((p) => p.text)).toEqual(["둘째예요."]);
  });

  it("keeps the one wait across a failed sentence asked for again", async () => {
    const { begins, shows } = her(
      host([
        [200, { ok: false, reason: "failed" }],
        [2300, CLIP],
      ]),
      "다시 물어볼게요.",
    );
    await vi.advanceTimersByTimeAsync(4000);
    expect(shows).toEqual([[0, SOUL_FIRST_MS]]);
    expect(begins).toEqual([[0, true, 2500]]);
  });

  it("does not hold a sentence fetched while the one before it played", async () => {
    const { begins, shows } = her(
      host([
        [300, CLIP],
        [1000, CLIP],
      ]),
      "첫째예요. 둘째예요.",
    );
    await vi.advanceTimersByTimeAsync(5000);
    expect(shows).toEqual([]);
    expect(begins).toEqual([
      [0, true, 300],
      [1, true, 300 + CLIP_MS],
    ]);
  });

  it("waits again for a later sentence whose audio is slow", async () => {
    const { begins, shows } = her(
      host([
        [100, CLIP],
        [5000, CLIP],
      ]),
      "첫째예요. 둘째는 늦어요.",
    );
    await vi.advanceTimersByTimeAsync(8000);
    // Both were asked at once; the second's turn came at 900 ms, and it showed 1.2 s after that.
    expect(shows).toEqual([[1, 100 + CLIP_MS + SOUL_FIRST_MS]]);
    expect(begins).toEqual([
      [0, true, 100],
      [1, true, 5000],
    ]);
  });

  it("stopped while it shows, nothing more begins", async () => {
    const { reply, begins, shows, played } = her(host([[3000, CLIP]]), "곧 말할게요.");
    await vi.advanceTimersByTimeAsync(SOUL_FIRST_MS + 100);
    reply?.stop();
    await vi.advanceTimersByTimeAsync(5000);
    await reply?.done;
    expect(shows).toEqual([[0, SOUL_FIRST_MS]]);
    expect(begins).toEqual([]);
    expect(played).toEqual([]);
  });
});
