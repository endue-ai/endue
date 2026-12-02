import { describe, expect, test, vi } from "vitest";
import { speakAloud, syllablePulses, syllables, voiceIf } from "./mouth";
import type { Speech } from "./talk";

describe("one pulse per syllable", () => {
  test("Hangul counts its blocks, Latin its vowel groups, and every word has one", () => {
    expect(syllables("안녕하세요.")).toBe(5);
    expect(syllables("morning")).toBe(2);
    expect(syllables("Eris,")).toBe(2);
    expect(syllables("9:30")).toBe(1);
    expect(syllables("Eris는")).toBe(3);
  });

  test("a word's syllables share the time until the next word", () => {
    const pulses = syllablePulses(
      [
        { word: "좋은", at: 0 },
        { word: "아침", at: 400 },
      ],
      140,
    );
    expect(pulses).toEqual([0, 180, 400, 526]);
  });
});

describe("her voice as the profile allows it", () => {
  test("a_profile_with_voice_off_is_not_spoken_aloud", () => {
    const spoken: string[] = [];
    const speech: Speech = { done: Promise.resolve(), stop: () => {} };
    const speak = (text: string) => {
      spoken.push(text);
      return speech;
    };
    let voice = false;
    const say = voiceIf(() => voice, speak);
    expect(say("Good morning", "en")).toBeNull();
    expect(spoken).toEqual([]);
    voice = true;
    expect(say("Good morning", "en")).toBe(speech);
    expect(spoken).toEqual(["Good morning"]);
  });
});

test("the first system reply uses a conversational voice for the requested language", () => {
  const character = { name: "Albert", lang: "en-US", localService: true };
  const korean = { name: "Yuna", lang: "ko_KR", localService: true };
  const english = { name: "Samantha", lang: "en-US", localService: true };
  const voices = vi.fn(() => [character, korean, english]);
  const speak = vi.fn();
  vi.stubGlobal("SpeechSynthesisUtterance", class {});
  vi.stubGlobal("speechSynthesis", { getVoices: voices, cancel: vi.fn(), speak });
  try {
    speakAloud("Hello", "en");
    expect(speak.mock.lastCall?.[0]).toMatchObject({ lang: "en-US", voice: english });
    speakAloud("안녕하세요", "ko");
    expect(speak.mock.lastCall?.[0]).toMatchObject({ lang: "ko-KR", voice: korean });
    voices.mockReturnValue([character]);
    speakAloud("Hello", "en");
    expect(speak.mock.lastCall?.[0].lang).toBe("en-US");
    expect(speak.mock.lastCall?.[0].voice).toBeUndefined();
  } finally {
    vi.unstubAllGlobals();
  }
});
