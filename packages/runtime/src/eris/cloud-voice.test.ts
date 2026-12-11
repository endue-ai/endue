// Eris spoken through endue AI while signed in (ADR 0515): her reply goes sentence by sentence, the
// next one fetched while one plays; any miss (closed, failed, slow) hands the rest to the desk's
// own voice, and a stop ends it at once.
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  type CloudSpoken,
  type CloudVoiceHost,
  cloudReply,
  SPEECH_DEADLINE_MS,
  sentences,
} from "./cloud-voice";
import type { Speech, TalkLang } from "./talk";

afterEach(() => {
  vi.useRealTimers();
});

/** A clip the test ends by hand, and whether it was stopped. */
function clip() {
  let end: () => void = () => {};
  let fail: (e: Error) => void = () => {};
  const done = new Promise<void>((resolve, reject) => {
    end = resolve;
    fail = reject;
  });
  const stop = vi.fn(() => end());
  return { speech: { done, stop } satisfies Speech, end: () => end(), fail, stop };
}

/** endue AI whose sentences answer when the test says. */
function cloud(answer?: (text: string, seq: number) => Promise<CloudSpoken>) {
  const asked: { text: string; lang: string; seq: number }[] = [];
  const pending = new Map<number, (spoken: CloudSpoken) => void>();
  const host: CloudVoiceHost = {
    ready: vi.fn(async () => true),
    dictate: vi.fn(async () => ({ ok: true as const, text: "" })),
    speech: vi.fn((text: string, lang: string, seq: number) => {
      asked.push({ text, lang, seq });
      if (answer) return answer(text, seq);
      return new Promise<CloudSpoken>((resolve) => pending.set(seq, resolve));
    }),
  };
  const give = (seq: number, spoken?: CloudSpoken) =>
    pending.get(seq)?.(spoken ?? { ok: true, format: "mp3", data: `clip-${seq}` });
  return { host, asked, give };
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("sentences", () => {
  it("splits Korean and English replies into the sentences she says", () => {
    expect(sentences("안녕하세요. 오늘 일정은 세 개예요! 첫 번째는 10시입니다.", "ko")).toEqual([
      "안녕하세요.",
      "오늘 일정은 세 개예요!",
      "첫 번째는 10시입니다.",
    ]);
    expect(sentences("Good evening.  All set?\nYes!", "en")).toEqual([
      "Good evening.",
      "All set?",
      "Yes!",
    ]);
    expect(sentences("   ", "en")).toEqual([]);
  });

  it("never hands endue AI more than it speaks at once", () => {
    const long = `${"word ".repeat(400)}end.`;
    const parts = sentences(long, "en");
    expect(parts.length).toBeGreaterThan(1);
    expect(parts.every((p) => p.length <= 1000)).toBe(true);
    expect(parts.join(" ")).toBe(long.trim());
  });
});

describe("cloudReply", () => {
  it("plays the sentences in order while fetching the next", async () => {
    const { host, asked, give } = cloud();
    const played: string[] = [];
    const clips: ReturnType<typeof clip>[] = [];
    const local = vi.fn(() => clip().speech);
    const speak = cloudReply({
      host,
      on: () => true,
      local,
      play: (_format, data) => {
        played.push(data);
        const c = clip();
        clips.push(c);
        return c.speech;
      },
    });
    const speech = speak("First one. Second one. Third one.", "en");
    expect(speech?.waitForEnd).toBe(true);
    // The first two are asked at once, so the second is ready when the first ends.
    expect(asked.map((a) => a.seq)).toEqual([0, 1]);
    expect(asked[0]).toEqual({ text: "First one.", lang: "en", seq: 0 });
    give(1);
    give(0);
    await flush();
    expect(played).toEqual(["clip-0"]);
    expect(asked.map((a) => a.seq)).toEqual([0, 1]);
    clips[0]?.end();
    await flush();
    // One sentence ahead: the third is asked as the second starts.
    expect(played).toEqual(["clip-0", "clip-1"]);
    expect(asked.map((a) => a.seq)).toEqual([0, 1, 2]);
    give(2);
    clips[1]?.end();
    await flush();
    clips[2]?.end();
    await speech?.done;
    expect(played).toEqual(["clip-0", "clip-1", "clip-2"]);
    expect(local).not.toHaveBeenCalled();
  });

  it("hands the rest to the desk's voice after a miss", async () => {
    const said = clip();
    const local = vi.fn(() => said.speech);
    const speak = cloudReply({
      host: cloud(async (_text, seq) =>
        seq === 0
          ? { ok: true, format: "mp3", data: "a" }
          : { ok: false, reason: "failed" as const },
      ).host,
      on: () => true,
      local,
      play: () => ({ done: Promise.resolve(), stop: () => {} }),
    });
    const speech = speak("One. Two. Three.", "en");
    await vi.waitFor(() => expect(local).toHaveBeenCalledWith("Two. Three.", "en"));
    said.end();
    await speech?.done;
  });

  it("hands the rest to the desk's voice when endue AI is slow", async () => {
    vi.useFakeTimers();
    const said = clip();
    const local = vi.fn(() => said.speech);
    const { host } = cloud();
    const speak = cloudReply({ host, on: () => true, local, play: () => clip().speech });
    const speech = speak("하나. 둘.", "ko");
    await vi.advanceTimersByTimeAsync(SPEECH_DEADLINE_MS + 1);
    expect(local).toHaveBeenCalledWith("하나. 둘.", "ko");
    said.end();
    await speech?.done;
  });

  it("a closed voice rests endue AI for the next replies", async () => {
    const local = vi.fn(() => ({ done: Promise.resolve(), stop: () => {} }));
    const { host } = cloud(async () => ({ ok: false, reason: "closed" as const }));
    const speak = cloudReply({ host, on: () => true, local, play: () => clip().speech });
    await speak("One.", "en")?.done;
    await speak("Two.", "en")?.done;
    expect(host.speech).toHaveBeenCalledTimes(1);
    expect(local).toHaveBeenCalledTimes(2);
  });

  it("a stop ends playback and asks for nothing more", async () => {
    const { host, asked, give } = cloud();
    const playing = clip();
    const local = vi.fn(() => clip().speech);
    const speak = cloudReply({ host, on: () => true, local, play: () => playing.speech });
    const speech = speak("One. Two. Three.", "en");
    give(0);
    await flush();
    speech?.stop();
    await speech?.done;
    expect(playing.stop).toHaveBeenCalled();
    give(1);
    await flush();
    expect(asked.map((a) => a.seq)).toEqual([0, 1]);
    expect(local).not.toHaveBeenCalled();
  });

  it("off, without a host, or in a language endue AI does not speak, the desk's voice says it", () => {
    const local = vi.fn(() => clip().speech);
    const { host } = cloud();
    cloudReply({ host, on: () => false, local })("One.", "en");
    cloudReply({ on: () => true, local })("One.", "en");
    cloudReply({ host, on: () => true, local })("こんにちは。", "ja" as TalkLang);
    expect(host.speech).not.toHaveBeenCalled();
    expect(local).toHaveBeenCalledTimes(3);
  });
});
