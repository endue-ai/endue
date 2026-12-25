// Her voice through the desk's own output (#1270, ADR 0610): endue AI's clips are decoded in the
// page and sent to the core as pieces of one line, a stop hushes the line, and audio.played ends it.
import { describe, expect, it, vi } from "vitest";
import {
  type Decode,
  deskVoice,
  PIECE_SECONDS,
  type VoiceOutHost,
  type VoicePlayed,
} from "./voice-out";

/** The desk's output, as the core answers it: pieces kept, ends played by the test. */
function output() {
  const pieces: {
    line: string;
    samples: Int16Array;
    rate: number;
    last: boolean;
    text?: string;
  }[] = [];
  const listeners = new Set<(played: VoicePlayed) => void>();
  const out: VoiceOutHost = {
    play: vi.fn(async (line, samples, rate, last, text) => {
      pieces.push({ line, samples: samples.slice(), rate, last, ...(text ? { text } : {}) });
    }),
    hush: vi.fn(async () => {}),
    onPlayed(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
  const played = (played: VoicePlayed) => {
    for (const listener of [...listeners]) listener(played);
  };
  return { out, pieces, played, listening: () => listeners.size };
}

/** A decoder that gives `seconds` of a ramp at 24 kHz, whatever the clip. */
const ramp =
  (seconds: number): Decode =>
  async () => ({
    samples: Float32Array.from({ length: seconds * 24_000 }, (_, i) => ((i % 200) - 100) / 100),
    sampleRate: 24_000,
  });

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));
const clip = btoa("an mp3 clip");

describe("her voice through the desk", () => {
  it("plays a clip at the loudness the desk names, read at each clip (ADR 0919)", async () => {
    const desk = output();
    const whisper: Decode = async () => ({
      samples: Float32Array.from({ length: 2400 }, (_, i) => 0.05 * Math.sin(i / 4)),
      sampleRate: 24_000,
    });
    let db = -13;
    const say = deskVoice(desk.out, whisper, () => db);
    say(clip, "하나.");
    await flush();
    db = -30;
    say(clip, "둘.");
    await flush();
    const peakOf = (i: number) => Math.max(...[...(desk.pieces[i]?.samples ?? [])].map(Math.abs));
    const quietPeak = Math.round(0.05 * 32767);
    expect(peakOf(0)).toBeGreaterThan(quietPeak * 4);
    expect(peakOf(0)).toBeLessThanOrEqual(32767);
    expect(peakOf(1)).toBeLessThan(quietPeak);
    // Without a level the clip plays as it came.
    deskVoice(desk.out, whisper)(clip, "셋.");
    await flush();
    expect(peakOf(2)).toBe(quietPeak);
  });

  it("plays endue AI's clips through the desk and hushes them", async () => {
    const desk = output();
    const say = deskVoice(desk.out, ramp(12));
    const speech = say(clip, "네, 지금 열게요.");
    await flush();
    // Twelve seconds go as two pieces of one line: ten seconds, then the last two.
    expect(desk.pieces.map((p) => [p.samples.length, p.last])).toEqual([
      [PIECE_SECONDS * 24_000, false],
      [2 * 24_000, true],
    ]);
    const [first, second] = desk.pieces;
    expect(first?.line).toBe(second?.line);
    expect(first?.rate).toBe(24_000);
    // LINEAR16: -1 is the bottom of the range, and the text goes with the first piece only.
    expect(first?.samples[0]).toBe(-32767);
    expect(first?.text).toBe("네, 지금 열게요.");
    expect(second?.text).toBeUndefined();

    // audio.played, done, for this line ends the speech; another line's end does not.
    let ended = false;
    void speech.done.then(() => {
      ended = true;
    });
    desk.played({ line: "someone-else", reason: "done" });
    await flush();
    expect(ended).toBe(false);
    desk.played({ line: first?.line ?? "", reason: "done" });
    await flush();
    expect(ended).toBe(true);
    expect(desk.listening()).toBe(0);
    // Stopping a line that ended asks nothing of the core.
    speech.stop();
    expect(desk.out.hush).not.toHaveBeenCalled();

    // A stop hushes the line playing and ends the speech at once.
    const next = deskVoice(desk.out, ramp(1))(clip, "다음 줄");
    await flush();
    next.stop();
    await next.done;
    expect(desk.out.hush).toHaveBeenCalledTimes(1);
    expect(desk.listening()).toBe(0);
  });

  it("hears a cut before the line ends, with the words that cut her", async () => {
    const desk = output();
    const speech = deskVoice(desk.out, ramp(1))(clip, "세 가지가 있어요.");
    await flush();
    const order: string[] = [];
    speech.onCut((heard) => order.push(`cut: ${heard}`));
    void speech.done.then(() => order.push("done"));
    desk.played({ line: desk.pieces[0]?.line ?? "", reason: "cut", heard: "잠깐" });
    await flush();
    expect(order).toEqual(["cut: 잠깐", "done"]);
    expect(desk.out.hush).not.toHaveBeenCalled();
  });

  it("a clip the page cannot decode fails the speech, so the desk's own voice takes over", async () => {
    const desk = output();
    const speech = deskVoice(desk.out, async () => {
      throw Error("not audio");
    })(clip);
    await expect(speech.done).rejects.toThrow("not audio");
    expect(desk.out.play).not.toHaveBeenCalled();
    expect(desk.listening()).toBe(0);
  });
});
