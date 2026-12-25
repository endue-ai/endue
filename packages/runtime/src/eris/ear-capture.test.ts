// Eris's ear through the bridge's microphone (#311, ADR 0406): inside CEF she listens through
// audio.capture, shows the input level, and hears the words the core's on-device recogniser makes.
import { LANGUAGES } from "@endue-ai/bridge";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { CaptureOptions, ShellBridge } from "../bridge/types";
import { type CloudEar, DICTATION_DEADLINE_MS } from "./cloud-ear";
import { cloudLangs } from "./cloud-langs";
import type { CloudHeard, CloudVoiceHost } from "./cloud-voice";
import { openMic } from "./ear";
import { captureEar, FINAL_WORDS_MS, QUICK_FINAL_MS } from "./ear-capture";
import { asEar, fakeMic } from "./mic-test";

/** 20 ms of a 500 Hz tone at `amplitude` (0..1), 16 kHz. */
const tone = (amplitude: number) =>
  Int16Array.from({ length: 320 }, (_, i) =>
    Math.round(amplitude * 32767 * Math.sin((2 * Math.PI * 500 * i) / 16000)),
  );

const sum = (bands: readonly number[]) => bands.reduce((a, b) => a + b, 0);

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("Eris's ear through audio.capture", () => {
  it("the ear listens through audio.capture and asks for words in the desk's language", async () => {
    const mic = fakeMic();
    const ear = asEar(await openMic("ko", undefined, mic.audio));
    expect(ear.live).toBe(true);
    expect(ear.words).toBe(true);
    expect(mic.audio.capture).toHaveBeenCalledTimes(1);
    expect(mic.options()?.transcribe).toEqual({ lang: "ko" });

    mic.frame(tone(0.5), -9);
    expect(sum(ear.bands(0))).toBeGreaterThan(0);
    mic.frame(new Int16Array(320), -100);
    expect(sum(ear.bands(20))).toBe(0);
  });

  it("the_ear_closes_with_the_final_words", async () => {
    const mic = fakeMic();
    const ear = asEar(await openMic("en", undefined, mic.audio));
    mic.heard("what");
    expect(ear.interim()).toBe("what");
    mic.heard("what time is");
    expect(ear.interim()).toBe("what time is");
    const closed = ear.close();
    mic.heard("what time is it", true);
    await expect(closed).resolves.toBe("what time is it");
    expect(mic.stop).toHaveBeenCalledTimes(1);
  });

  it("without final words in time, the ear closes with the words so far", async () => {
    vi.useFakeTimers();
    const mic = fakeMic();
    const ear = asEar(await openMic("en", undefined, mic.audio));
    mic.heard("hello there");
    const closed = ear.close();
    await vi.advanceTimersByTimeAsync(FINAL_WORDS_MS + 10);
    await expect(closed).resolves.toBe("hello there");
  });

  it("with words so far, the line waits only briefly for the final ones (#1651)", async () => {
    vi.useFakeTimers();
    const mic = fakeMic();
    // The recogniser takes its time over the end: the line does not wait for the stop.
    mic.stop.mockImplementation(() => new Promise<void>(() => {}));
    const ear = asEar(await openMic("en", undefined, mic.audio));
    mic.heard("open my mail");
    let line: string | undefined;
    void ear.close().then((text) => {
      line = text;
    });
    await vi.advanceTimersByTimeAsync(QUICK_FINAL_MS - 50);
    expect(line).toBeUndefined();
    await vi.advanceTimersByTimeAsync(60);
    expect(line).toBe("open my mail");
    expect(mic.stop).toHaveBeenCalledTimes(1);

    // Final words that come in that time win.
    const second = asEar(await openMic("en", undefined, mic.audio));
    mic.heard("what time");
    const closed = second.close();
    mic.heard("what time is it", true);
    await expect(closed).resolves.toBe("what time is it");
  });

  it("with no words so far, the line waits the long wait for the final ones", async () => {
    vi.useFakeTimers();
    const mic = fakeMic();
    const ear = asEar(await openMic("en", undefined, mic.audio));
    let line: string | undefined;
    void ear.close().then((text) => {
      line = text;
    });
    await vi.advanceTimersByTimeAsync(QUICK_FINAL_MS + 100);
    expect(line).toBeUndefined();
    mic.heard("late words", true);
    await vi.advanceTimersByTimeAsync(0);
    expect(line).toBe("late words");
  });

  it("an_ear_without_a_recogniser_says_it_hears_no_words", async () => {
    const mic = fakeMic("unheard");
    await expect(openMic("en", undefined, mic.audio)).resolves.toBe("unheard");
    const refused = fakeMic("speech-refused");
    await expect(openMic("en", undefined, refused.audio)).resolves.toBe("speech-refused");
    // A page with no core and no recognition of its own opens no microphone either.
    vi.stubGlobal("SpeechRecognition", undefined);
    vi.stubGlobal("webkitSpeechRecognition", undefined);
    await expect(openMic("en", undefined, undefined)).resolves.toBe("unheard");
  });

  it("an ended capture goes silent at once", async () => {
    const mic = fakeMic();
    const ear = asEar(await openMic("en", undefined, mic.audio));
    mic.frame(tone(0.5), -9);
    expect(sum(ear.bands(0))).toBeGreaterThan(0);
    mic.end();
    expect(sum(ear.bands(20))).toBe(0);
  });

  it("a refused capture is no ear", async () => {
    const mic = fakeMic(null);
    await expect(openMic("en", undefined, mic.audio)).resolves.toBeNull();
    expect(mic.audio.capture).toHaveBeenCalledTimes(1);
  });

  it("the bridge's capture comes first even where the page names Web Speech", async () => {
    vi.stubGlobal(
      "SpeechRecognition",
      class {
        start() {}
        stop() {}
      },
    );
    const mic = fakeMic();
    asEar(await openMic("en", undefined, mic.audio));
    expect(mic.audio.capture).toHaveBeenCalledTimes(1);
  });

  it("with recognition but no microphone anywhere there is no ear", async () => {
    vi.stubGlobal("SpeechRecognition", class {});
    await expect(openMic("en", undefined, undefined)).resolves.toBeNull();
  });
});

describe("Eris's ear in each of the desk's six languages", () => {
  it.each(LANGUAGES)("over the bridge, a %s desk is heard in its own language", async (lang) => {
    const mic = fakeMic();
    asEar(await openMic(lang, undefined, mic.audio));
    expect(mic.options()?.transcribe).toEqual({ lang });
  });

  it.each([
    ["ko", "ko-KR"],
    ["en", "en-US"],
    ["ja", "ja-JP"],
    ["zh", "zh-CN"],
    ["fr", "fr-FR"],
    ["de", "de-DE"],
  ] as const)("in a page, a %s desk's own recognition listens in %s", async (lang, locale) => {
    const made: Array<{ lang: string }> = [];
    vi.stubGlobal(
      "SpeechRecognition",
      class {
        lang = "";
        constructor() {
          made.push(this);
        }
        start() {}
        stop() {}
      },
    );
    const track = { stop: vi.fn() };
    vi.stubGlobal("navigator", {
      mediaDevices: { getUserMedia: vi.fn(async () => ({ getTracks: () => [track] })) },
    });
    const audio = {
      sampleRate: 48000,
      resume: async () => {},
      close: async () => {},
      createAnalyser: () => ({ frequencyBinCount: 128, connect: () => {} }),
      createMediaStreamSource: () => ({ connect: () => {} }),
    } as unknown as AudioContext;
    asEar(await openMic(lang, audio, undefined));
    expect(made.map((r) => r.lang)).toEqual([locale]);
  });
});

/** endue AI's ear, answering each turn with `heard`, and on or off by `on`. */
function cloudEar(heard: () => Promise<CloudHeard>, on = true) {
  const dictate = vi.fn((_wav: string, _ms: number, _lang: string) => heard());
  const host: CloudVoiceHost = {
    ready: async () => true,
    dictate,
    speech: async () => ({ ok: false, reason: "failed" }),
  };
  return { cloud: { host, on: () => on, langs: cloudLangs() } satisfies CloudEar, dictate };
}

/** `seconds` of a tone in 20 ms frames at `rate`. */
function speak(mic: ReturnType<typeof fakeMic>, seconds: number, rate = 16000) {
  const size = rate / 50;
  const frame = Int16Array.from({ length: size }, (_, i) => Math.round(9000 * Math.sin(i / 3)));
  for (let i = 0; i < seconds * 50; i++) mic.frame(frame, -12, rate);
}

describe("Eris's ear through endue AI (ADR 0515, ADR 0730)", () => {
  it("the device's words stand, and nothing of the line leaves the computer", async () => {
    const mic = fakeMic();
    const { cloud, dictate } = cloudEar(async () => ({ ok: true, text: "never" }));
    const ear = asEar(await openMic("ko", undefined, mic.audio, cloud));
    speak(mic, 1, 48000);
    const closed = ear.close();
    mic.heard("볼륨 30으로 맞춰 줘", true);
    await expect(closed).resolves.toBe("볼륨 30으로 맞춰 줘");
    expect(dictate).not.toHaveBeenCalled();
  });

  it("with no words from the device, the turn goes as one 16 kHz mono WAV and endue AI's words are final", async () => {
    const mic = fakeMic();
    const { cloud, dictate } = cloudEar(async () => ({ ok: true, text: " 볼륨 30으로 맞춰 줘 " }));
    const ear = asEar(await openMic("ko", undefined, mic.audio, cloud));
    speak(mic, 1, 48000);
    const closed = ear.close();
    mic.heard("", true);
    await expect(closed).resolves.toBe("볼륨 30으로 맞춰 줘");
    expect(dictate).toHaveBeenCalledTimes(1);
    const [wav, durationMs, lang] = dictate.mock.calls[0] ?? [];
    expect(lang).toBe("ko");
    expect(durationMs).toBe(1000);
    const bytes = Buffer.from(wav ?? "", "base64");
    expect(bytes.subarray(0, 4).toString()).toBe("RIFF");
    expect(bytes.subarray(8, 12).toString()).toBe("WAVE");
    expect(bytes.readUInt16LE(22)).toBe(1);
    expect(bytes.readUInt32LE(24)).toBe(16000);
    expect(bytes.readUInt16LE(34)).toBe(16);
    expect(bytes.length).toBe(44 + 16000 * 2);
  });

  it("on a miss or empty words from endue AI too, the line has no words", async () => {
    for (const answer of [
      { ok: false, reason: "failed" },
      { ok: true, text: "   " },
    ] as CloudHeard[]) {
      const mic = fakeMic();
      const { cloud, dictate } = cloudEar(async () => answer);
      const ear = asEar(await openMic("en", undefined, mic.audio, cloud));
      speak(mic, 1);
      const closed = ear.close();
      mic.heard("", true);
      await expect(closed).resolves.toBe("");
      expect(dictate).toHaveBeenCalledTimes(1);
    }
  });

  it("a late answer does not hold the turn", async () => {
    vi.useFakeTimers();
    const mic = fakeMic();
    const { cloud } = cloudEar(() => new Promise<CloudHeard>(() => {}));
    const ear = asEar(await openMic("en", undefined, mic.audio, cloud));
    speak(mic, 1);
    const closed = ear.close();
    mic.heard("", true);
    await vi.advanceTimersByTimeAsync(DICTATION_DEADLINE_MS + 10);
    await expect(closed).resolves.toBe("");
  });

  it("off, or a turn too short or too long for endue AI, nothing leaves the computer", async () => {
    for (const [on, seconds] of [
      [false, 1],
      [true, 0.2],
      [true, 19],
    ] as const) {
      const mic = fakeMic();
      const { cloud, dictate } = cloudEar(async () => ({ ok: true, text: "never" }), on);
      const ear = asEar(await openMic("en", undefined, mic.audio, cloud));
      speak(mic, seconds);
      const closed = ear.close();
      mic.heard("on the desk", true);
      await expect(closed).resolves.toBe("on the desk");
      expect(dictate).not.toHaveBeenCalled();
    }
  });

  it("a language endue AI answers it does not hear is sent once, then stays on the computer", async () => {
    const { cloud, dictate } = cloudEar(async () => ({ ok: false, reason: "unsupported" }));
    for (const heard of ["", "", "こんにちは"]) {
      const mic = fakeMic();
      const ear = asEar(await openMic("ja", undefined, mic.audio, cloud));
      speak(mic, 1);
      const closed = ear.close();
      mic.heard(heard, true);
      await expect(closed).resolves.toBe(heard);
    }
    expect(dictate.mock.calls.map((call) => call[2])).toEqual(["ja"]);
  });

  it("a wake capture never sends endue AI anything", async () => {
    const mic = fakeMic();
    const { cloud, dictate } = cloudEar(async () => ({ ok: true, text: "never" }));
    const capture = mic.audio.capture;
    if (!capture) throw Error("the fake has a capture");
    const ear = asEar(await captureEar(capture, "en", { onWake: () => {} }, cloud));
    speak(mic, 1);
    const closed = ear.close();
    mic.heard("", true);
    await closed;
    expect(dictate).not.toHaveBeenCalled();
  });
});

describe("an echo ear (#1270, ADR 0610)", () => {
  it("asks for her voice taken out, and is no ear where the desk cannot take it out", async () => {
    const mic = fakeMic();
    const capture = mic.audio.capture as NonNullable<ShellBridge["audio"]["capture"]>;
    // This microphone answers without echo: her voice would be heard as the person's.
    await expect(captureEar(capture, "ko", undefined, undefined, true)).resolves.toBeNull();
    expect(mic.options()?.echo).toBe(true);
    expect(mic.stop).toHaveBeenCalledTimes(1);

    const stop = vi.fn(async () => {});
    let options: CaptureOptions | undefined;
    const echoing: typeof capture = async (_frame, _ended, o) => {
      options = o;
      return { captureId: "c2", echo: true, stop };
    };
    const ear = asEar(await captureEar(echoing, "ko", undefined, undefined, true));
    expect(options).toMatchObject({ transcribe: { lang: "ko" }, echo: true });
    expect(ear.words).toBe(true);
    expect(stop).not.toHaveBeenCalled();
  });
});

describe("the line's audio for the voice check (ADR 0613)", () => {
  it("keeps the line at 16 kHz on this computer, with or without endue AI, after her name", async () => {
    for (const cloud of [
      undefined,
      cloudEar(async () => ({ ok: false, reason: "failed" }), false),
    ]) {
      const mic = fakeMic();
      const ear = asEar(await openMic("en", undefined, mic.audio, cloud?.cloud));
      expect(ear.voice?.()).toBeUndefined();
      speak(mic, 1, 48000);
      const voice = ear.voice?.();
      expect(voice).toBeInstanceOf(Int16Array);
      expect(voice?.length).toBe(16000);
      cloud && expect(cloud.dictate).not.toHaveBeenCalled();
    }
    const mic = fakeMic();
    const capture = mic.audio.capture as NonNullable<ShellBridge["audio"]["capture"]>;
    const ear = asEar(await captureEar(capture, "en", { onWake: () => {} }));
    // A wake capture keeps nothing heard before her name.
    speak(mic, 1);
    expect(ear.voice?.()).toBeUndefined();
    mic.options()?.onWake?.(0.9);
    speak(mic, 0.5);
    expect(ear.voice?.()?.length).toBe(8000);
  });
});

describe("her turn ear where the desk plays her voice (ADR 0877)", () => {
  it("prefers her voice taken out, says so, and hears plain where the desk cannot", async () => {
    const mic = fakeMic();
    const capture = mic.audio.capture as NonNullable<ShellBridge["audio"]["capture"]>;
    // This microphone answers without echo: the ear stays, plain.
    const plain = asEar(await captureEar(capture, "ko", undefined, undefined, "prefer"));
    expect(mic.options()?.echo).toBe(true);
    expect(mic.stop).not.toHaveBeenCalled();
    expect(plain.echoed).toBeUndefined();
    mic.heard("내일 일정");
    expect(plain.interim()).toBe("내일 일정");

    const stop = vi.fn(async () => {});
    const echoing: typeof capture = async () => ({ captureId: "c2", echo: true, stop });
    const echoed = asEar(await captureEar(echoing, "ko", undefined, undefined, "prefer"));
    expect(echoed.echoed).toBe(true);
    // The cut-in ear's own ask is unchanged.
    const cutIn = asEar(await captureEar(echoing, "ko", undefined, undefined, true));
    expect(cutIn.echoed).toBe(true);
  });

  it("asks for it only where the desk plays her voice itself", async () => {
    const without = fakeMic();
    asEar(await openMic("ko", undefined, without.audio));
    expect(without.options()?.echo).toBeUndefined();

    const mic = fakeMic();
    const out = { play: vi.fn(), hush: vi.fn(), onPlayed: vi.fn() };
    const audio = { ...mic.audio, out } as unknown as ShellBridge["audio"];
    const ear = asEar(await openMic("ko", undefined, audio));
    expect(mic.options()?.echo).toBe(true);
    expect(ear.echoed).toBeUndefined();
  });
});
