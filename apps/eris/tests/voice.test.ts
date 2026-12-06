import { describe, expect, it, vi } from "vitest";
import { createVoice, pickVoice } from "../ui/voice.js";

const voice = (name: string, lang = "en-US") => ({ name, lang }) as SpeechSynthesisVoice;

describe("Eris's voice", () => {
  it("is a male voice in the desk's language, best match first", () => {
    const voices = [voice("Daniel", "en-GB"), voice("Samantha"), voice("Evan (Enhanced)")];
    expect(pickVoice(voices)?.name).toBe("Evan (Enhanced)");
    expect(pickVoice([voice("Microsoft David Desktop")])?.name).toBe("Microsoft David Desktop");
    expect(pickVoice([voice("Reed (한국어(대한민국))", "ko-KR")], "ko")?.name).toBe(
      "Reed (한국어(대한민국))",
    );
  });

  it("is no voice at all rather than someone else's", () => {
    expect(pickVoice([voice("Samantha"), voice("Daniel", "ko-KR")])).toBeNull();
    expect(pickVoice([voice("Daniel", "en-GB")], "ko")).toBeNull();
    expect(pickVoice([])).toBeNull();
  });

  it("stays silent in automated browsers", () => {
    const speak = vi.fn();
    const win = {
      navigator: { webdriver: true },
      speechSynthesis: { speak, cancel: vi.fn(), getVoices: () => [voice("Samantha")] },
      SpeechSynthesisUtterance: class {},
    };
    createVoice(win).speak("Hello.");
    expect(speak).not.toHaveBeenCalled();
  });

  it("speaks with the chosen voice otherwise", () => {
    const speak = vi.fn();
    const win = {
      navigator: { webdriver: false },
      speechSynthesis: { speak, cancel: vi.fn(), getVoices: () => [voice("Daniel", "en-GB")] },
      SpeechSynthesisUtterance: class {
        text: string;
        constructor(text: string) {
          this.text = text;
        }
      },
    };
    createVoice(win).speak("I'm E.R.I.S.");
    expect(speak).toHaveBeenCalledTimes(1);
    expect(speak.mock.calls[0]?.[0]).toMatchObject({ text: "I'm E. R. I. S.", pitch: 1.05 });
  });
});
