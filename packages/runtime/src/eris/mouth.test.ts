import { LANGUAGES, type Language } from "@endue-ai/bridge";
import { describe, expect, test, vi } from "vitest";
import { msPerChar, syllablePulses, syllables, voiceIf } from "./mouth";
import type { Speech } from "./talk";

describe("one pulse per syllable", () => {
  test("Hangul counts its blocks, Latin its vowel groups, and every word has one", () => {
    expect(syllables("안녕하세요.")).toBe(5);
    expect(syllables("morning")).toBe(2);
    expect(syllables("Eris,")).toBe(2);
    expect(syllables("9:30")).toBe(1);
    expect(syllables("Eris는")).toBe(3);
    expect(syllables("開きました。")).toBe(5);
    expect(syllables("已打开。")).toBe(3);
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

test("a character takes longer to say in Korean, Japanese and Chinese than in a Latin script", () => {
  expect(msPerChar("ko")).toBe(140);
  expect(msPerChar("ja")).toBe(120);
  expect(msPerChar("zh")).toBe(180);
  for (const lang of ["en", "fr", "de"] as const) expect(msPerChar(lang)).toBe(62);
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

  test("she speaks every one of the desk's languages (ADR 0493)", () => {
    const speak = vi.fn(
      (_text: string, _lang: Language): Speech => ({ done: Promise.resolve(), stop: () => {} }),
    );
    const say = voiceIf(() => true, speak);
    for (const lang of LANGUAGES) expect(say("…", lang)).not.toBeNull();
    expect(speak.mock.calls.map((call) => call[1])).toEqual([...LANGUAGES]);
  });
});
