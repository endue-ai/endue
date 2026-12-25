// Eris spoken through endue AI while signed in (ADR 0515): her reply goes sentence by sentence, the
// next one fetched while one plays, and a stop ends it at once. endue AI is her only voice
// (ADR 0827): a sentence it does not say stays as soul text, and no voice of the desk's says it.
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  type CloudSpoken,
  type CloudVoiceHost,
  cloudReply,
  cloudVoices,
  SPEECH_DEADLINE_MS,
  sentences,
} from "./cloud-voice";
import type { Speech, TalkLang } from "./talk";
import { spokenVoice } from "./voice-id";
import type { VoiceOutHost, VoicePlayed } from "./voice-out";

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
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
    const speak = cloudReply({
      host,
      on: () => true,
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
  });

  it("tells her acks the voice each sentence was read in", async () => {
    const { host, give } = cloud();
    const voice = spokenVoice();
    const speech = cloudVoices({ host, on: () => true, voice, play: () => clip().speech }).reply(
      "알겠어요. 볼게요.",
      "ko",
    );
    expect(voice.now()).toBeUndefined();
    give(0, { ok: true, format: "mp3", data: "a", voice: "male-1" });
    await flush();
    expect(voice.now()).toBe("male-1");
    speech?.stop();
  });

  it("asks for a failed sentence once more, and plays it in her voice when it comes", async () => {
    let failures = 1;
    const { host, asked } = cloud(async (_text, seq) => {
      if (seq === 1 && failures-- > 0) return { ok: false, reason: "failed" as const };
      return { ok: true, format: "mp3", data: `clip-${seq}` };
    });
    const played: string[] = [];
    const speech = cloudReply({
      host,
      on: () => true,
      play: (_format, data) => {
        played.push(data);
        return { done: Promise.resolve(), stop: () => {} };
      },
    })("One. Two. Three.", "en");
    await speech?.done;
    expect(played).toEqual(["clip-0", "clip-1", "clip-2"]);
    // The next sentence is fetched while the failed one is asked for again.
    expect(asked.map((a) => a.seq)).toEqual([0, 1, 2, 1]);
  });

  it("a sentence endue AI still does not say stays as soul text while it is read, then she goes on", async () => {
    const { host, asked } = cloud(async (_text, seq) =>
      seq === 1 ? { ok: false, reason: "failed" as const } : { ok: true, format: "mp3", data: "a" },
    );
    const waits: number[] = [];
    const played = vi.fn(() => ({ done: Promise.resolve(), stop: () => {} }));
    const speech = cloudReply({
      host,
      on: () => true,
      play: played,
      now: () => 0,
      wait: async (ms) => void waits.push(ms),
    })("One. Two. Three.", "en");
    const begins: [number, string, boolean][] = [];
    speech?.onBegin?.((i, text, exact) => begins.push([i, text, exact]));
    await speech?.done;
    // Asked once more, then shown: the third sentence is endue AI's again.
    expect(asked.map((a) => a.seq)).toEqual([0, 1, 2, 1]);
    expect(played).toHaveBeenCalledTimes(2);
    expect(begins).toEqual([
      [0, "One.", true],
      [1, "Two.", false],
      [2, "Three.", true],
    ]);
    expect(waits).toEqual(["Two.".length * 62]);
  });

  it("a slow sentence is not asked again: it shows as text, and the reply goes on in her voice", async () => {
    vi.useFakeTimers();
    const { host, asked, give } = cloud();
    const played: string[] = [];
    const speech = cloudReply({
      host,
      on: () => true,
      play: (_format, data) => {
        played.push(data);
        return { done: Promise.resolve(), stop: () => {} };
      },
    })("하나. 둘.", "ko");
    give(1);
    await vi.advanceTimersByTimeAsync(SPEECH_DEADLINE_MS + 1);
    await vi.advanceTimersByTimeAsync("하나.".length * 140);
    await speech?.done;
    expect(played).toEqual(["clip-1"]);
    expect(asked.map((a) => a.seq)).toEqual([0, 1]);
  });

  it("a clip that will not play leaves its sentence as text, read before the next plays", async () => {
    const waits: number[] = [];
    const { host } = cloud(async (_text, seq) => ({ ok: true, format: "mp3", data: `${seq}` }));
    const played: string[] = [];
    await cloudReply({
      host,
      on: () => true,
      now: () => 0,
      wait: async (ms) => void waits.push(ms),
      play: (_format, data) => {
        played.push(data);
        if (data === "0") return null;
        if (data === "1") return { done: Promise.reject(Error("no")), stop: () => {} };
        return { done: Promise.resolve(), stop: () => {} };
      },
    })("One. Two. Three.", "en")?.done;
    expect(played).toEqual(["0", "1", "2"]);
    expect(waits).toEqual(["One.".length * 62, "Two.".length * 62]);
  });

  it("closed or signed out, the rest of her lines are soul text only, and endue AI rests", async () => {
    let at = 0;
    const { host } = cloud(async (_text, seq) =>
      seq === 0
        ? { ok: true, format: "mp3", data: "a" }
        : { ok: false, reason: "signed_out" as const },
    );
    const play = vi.fn(() => ({ done: Promise.resolve(), stop: () => {} }));
    const voices = cloudVoices({ host, on: () => true, play, now: () => at, wait: async () => {} });
    expect(voices.resting()).toBe(false);
    const reply = voices.reply("One. Two. Three.", "en");
    const begins: [number, boolean][] = [];
    reply?.onBegin?.((i, _text, exact) => begins.push([i, exact]));
    await reply?.done;
    expect(begins).toEqual([
      [0, true],
      [1, false],
      [2, false],
    ]);
    // Nothing more is asked of endue AI while it rests: her next lines have no voice.
    expect(host.speech).toHaveBeenCalledTimes(2);
    expect(voices.resting()).toBe(true);
    expect(voices.reply("Four.", "en")).toBeNull();
    expect(voices.queue("en")).toBeNull();
    expect(play).toHaveBeenCalledTimes(1);
    at = 60_001;
    expect(voices.resting()).toBe(false);
    expect(voices.reply("Five.", "en")).not.toBeNull();
  });

  it("a streamed reply that endue AI stops speaking still shows each sentence that comes", async () => {
    const { host } = cloud(async () => ({ ok: false, reason: "closed" as const }));
    const queue = cloudVoices({ host, on: () => true, wait: async () => {} }).queue("ko");
    const begins: string[] = [];
    queue?.onBegin?.((_i, text) => begins.push(text));
    queue?.push("첫 문장.");
    await flush();
    queue?.push("둘째 문장.");
    queue?.end();
    await queue?.done;
    expect(begins).toEqual(["첫 문장.", "둘째 문장."]);
    // The first sentence was asked once more before endue AI rested (ADR 0919).
    expect(host.speech).toHaveBeenCalledTimes(2);
  });

  it("a stop ends playback and asks for nothing more", async () => {
    const { host, asked, give } = cloud();
    const playing = clip();
    const speak = cloudReply({ host, on: () => true, play: () => playing.speech });
    const speech = speak("One. Two. Three.", "en");
    give(0);
    await flush();
    speech?.stop();
    await speech?.done;
    expect(playing.stop).toHaveBeenCalled();
    give(1);
    await flush();
    expect(asked.map((a) => a.seq)).toEqual([0, 1]);
  });

  it("off, without a host, or in a language the desk does not have, she has no voice (ADR 0827)", () => {
    const { host } = cloud();
    expect(cloudReply({ host, on: () => false })("One.", "en")).toBeNull();
    expect(cloudReply({ on: () => true })("One.", "en")).toBeNull();
    expect(cloudReply({ host, on: () => true })("Hola.", "es" as TalkLang)).toBeNull();
    expect(cloudVoices({ host, on: () => false }).queue("en")).toBeNull();
    expect(host.speech).not.toHaveBeenCalled();
  });

  it("speaks through the desk's output where it has one", async () => {
    const lines: { line: string; text?: string }[] = [];
    const listeners = new Set<(played: VoicePlayed) => void>();
    const out: VoiceOutHost = {
      play: vi.fn(async (line, _samples, _rate, _last, text) => {
        lines.push({ line, ...(text ? { text } : {}) });
      }),
      hush: vi.fn(async () => {}),
      onPlayed: (listener) => {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
    };
    const played = (p: VoicePlayed) => {
      for (const listener of [...listeners]) listener(p);
    };
    const decode = async () => ({ samples: new Float32Array(2400), sampleRate: 24_000 });
    const { host, give } = cloud();
    const speech = cloudReply({ host, on: () => true, out, decode })("하나. 둘.", "ko");
    // The speech says the desk can hear past it.
    expect(speech?.onCut).toBeTypeOf("function");
    give(0, { ok: true, format: "mp3", data: btoa("one") });
    give(1, { ok: true, format: "mp3", data: btoa("two") });
    await vi.waitFor(() => expect(lines).toEqual([{ line: expect.any(String), text: "하나." }]));
    played({ line: lines[0]?.line ?? "", reason: "done" });
    await vi.waitFor(() => expect(lines[1]?.text).toBe("둘."));
    // A cut over the second sentence ends the reply, and is heard before it ends.
    const order: string[] = [];
    speech?.onCut?.((heard) => order.push(heard));
    void speech?.done.then(() => order.push("done"));
    played({ line: lines[1]?.line ?? "", reason: "cut", heard: "잠깐" });
    await speech?.done;
    expect(order).toEqual(["잠깐", "done"]);

    // Without the desk's output, the clips play in the page as before, and nothing hears past them.
    const sources: string[] = [];
    vi.stubGlobal(
      "Audio",
      class {
        onended: (() => void) | null = null;
        onerror: (() => void) | null = null;
        constructor(src: string) {
          sources.push(src);
        }
        play() {
          queueMicrotask(() => this.onended?.());
          return Promise.resolve();
        }
        pause() {}
        removeAttribute() {}
      },
    );
    const page = cloud();
    const inPage = cloudReply({ host: page.host, on: () => true })("하나.", "ko");
    expect(inPage?.onCut).toBeUndefined();
    page.give(0, { ok: true, format: "mp3", data: btoa("one") });
    await inPage?.done;
    expect(sources).toEqual([`data:audio/mpeg;base64,${btoa("one")}`]);
    expect(out.play).toHaveBeenCalledTimes(2);
  });

  it("speaks a streamed reply sentence by sentence as it arrives", async () => {
    const { host, asked, give } = cloud();
    const clips: ReturnType<typeof clip>[] = [];
    const played: string[] = [];
    const queue = cloudVoices({
      host,
      on: () => true,
      play: (_format, data) => {
        played.push(data);
        const c = clip();
        clips.push(c);
        return c.speech;
      },
    }).queue("ko");
    if (!queue) throw Error("endue AI speaks for her");
    const begins: [number, string, boolean][] = [];
    queue.onBegin?.((i, text, exact) => begins.push([i, text, exact]));
    // The first sentence is asked for the moment it comes.
    queue.push("첫 문장입니다.");
    expect(asked.map((a) => a.text)).toEqual(["첫 문장입니다."]);
    give(0);
    await flush();
    expect(played).toEqual(["clip-0"]);
    expect(begins).toEqual([[0, "첫 문장입니다.", true]]);
    // The next one, pushed while the first plays, is asked one ahead and plays after it.
    queue.push("둘째 문장입니다.");
    expect(asked.map((a) => a.seq)).toEqual([0, 1]);
    give(1);
    clips[0]?.end();
    await flush();
    expect(played).toEqual(["clip-0", "clip-1"]);
    let ended = false;
    void queue.done.then(() => {
      ended = true;
    });
    queue.end();
    clips[1]?.end();
    await flush();
    expect(ended).toBe(true);
    expect(begins.map(([i]) => i)).toEqual([0, 1]);
  });
});
