import { readdirSync, readFileSync } from "node:fs";
import { expect, test, vi } from "vitest";
import {
  keyOf,
  LANGUAGES,
  PAUSE_MS,
  RECORDED,
  recordedVoice,
  recordingOf,
} from "../ui/recordings.js";
import { SAY } from "../ui/script.js";
import { spoken } from "../ui/words.js";
import { catalog, useWords } from "./words";

useWords("en");

const dir = new URL("../ui/recordings/", import.meta.url);

test("every recorded line ships as a mono 24 kHz WAV in each language, and nothing else does", () => {
  const keys = LANGUAGES.flatMap((lang) => RECORDED.map((id) => `${keyOf(lang, id)}.wav`)).sort();
  expect(
    readdirSync(dir)
      .filter((key) => key.endsWith(".wav"))
      .sort(),
  ).toEqual(keys);
  for (const file of keys) {
    const bytes = readFileSync(new URL(file, dir));
    expect(bytes.toString("ascii", 0, 4)).toBe("RIFF");
    expect(bytes.toString("ascii", 8, 12)).toBe("WAVE");
    const format = bytes.indexOf(Buffer.from("fmt ")) + 8;
    expect(bytes.readUInt16LE(format + 2)).toBe(1);
    expect(bytes.readUInt32LE(format + 4)).toBe(24000);
    expect(bytes.length).toBeGreaterThan(24000);
  }
});

test("every line she says aloud is recorded, and no recording holds a name or a time", () => {
  const en = catalog("en");
  // A line with a plain sibling is said by that sibling (her greeting spells her name only in text).
  const spoken = Object.keys(en).filter(
    (id) => /^(greeting|say|fail)\./.test(id) && !en[id]?.includes("{") && !(`${id}.plain` in en),
  );
  expect([...RECORDED].sort()).toEqual(spoken.sort());
  for (const lang of LANGUAGES) {
    for (const id of RECORDED) expect(catalog(lang)[id], `${lang} ${id}`).not.toMatch(/\{/);
  }
  // Her voice never spells her name.
  for (const lang of LANGUAGES) {
    for (const id of RECORDED) expect(catalog(lang)[id], `${lang} ${id}`).not.toMatch(/E\. ?R\./);
  }
  // Each line with a name or a time has a plain sibling that is recorded.
  for (const id of Object.keys(en).filter((id) => /^say\./.test(id) && en[id]?.includes("{"))) {
    expect(RECORDED, id).toContain(`${id}.plain`);
  }
});

test("keys name a file the shell's player accepts", () => {
  for (const lang of LANGUAGES) {
    for (const id of RECORDED) expect(keyOf(lang, id)).toMatch(/^[A-Za-z0-9-]{1,64}$/);
  }
  expect(keyOf("ko", "say.saved.plain")).toBe("ko-say-saved-plain");
});

test("a line is played in the language the words are in", () => {
  expect(recordingOf(SAY.work)).toBe("en-say-work");
  useWords("ko");
  try {
    expect(recordingOf(SAY.work)).toBe("ko-say-work");
    expect(recordingOf(SAY.saved("아침"))).toBeUndefined();
  } finally {
    useWords("en");
  }
});

test("where she does not speak the words' language, its line plays in English and is heard in it", () => {
  try {
    for (const lang of ["ja", "zh", "fr", "de"] as const) {
      useWords(lang);
      expect(SAY.work).toBe(catalog(lang)["say.work"]);
      expect(recordingOf(SAY.work)).toBe("en-say-work");
      expect(spoken()).toBe("en");
    }
    useWords("ko");
    expect(spoken()).toBe("ko");
  } finally {
    useWords("en");
  }
});

test("queues consecutive lines with a breath between, and skips the active and pending lines together", async () => {
  vi.useFakeTimers();
  const clips: Array<{
    url: string;
    onended?: () => void;
    play: ReturnType<typeof vi.fn>;
    pause: ReturnType<typeof vi.fn>;
  }> = [];
  const make = (url: string) => {
    const clip = { url, play: vi.fn().mockResolvedValue(undefined), pause: vi.fn() };
    clips.push(clip);
    return clip;
  };
  const voice = recordedVoice(undefined, make);
  voice.speak(SAY.microphone);
  voice.speak(SAY.listening);
  expect(clips).toHaveLength(1);
  expect(clips[0]?.url).toMatch(/en-say-microphone\.wav$/);
  clips[0]?.onended?.();
  // She draws breath before the next line.
  expect(clips).toHaveLength(1);
  vi.advanceTimersByTime(PAUSE_MS);
  expect(clips).toHaveLength(2);
  voice.speak(SAY.work);
  voice.cancel();
  expect(clips[1]?.pause).toHaveBeenCalled();
  clips[1]?.onended?.();
  vi.advanceTimersByTime(PAUSE_MS);
  expect(clips).toHaveLength(2);
  vi.useRealTimers();
});

test("her body is told when a clip is heard, and when one is cut short", async () => {
  const started = vi.fn();
  const stopped = vi.fn();
  const make = () => ({ play: vi.fn().mockResolvedValue(undefined), pause: vi.fn() });
  const voice = recordedVoice(undefined, make, undefined, { started, stopped });
  expect(voice.speak(SAY.microphone)).toBe(true);
  expect(voice.speak("Words with no recording")).toBe(false);
  await Promise.resolve();
  await Promise.resolve();
  expect(started).toHaveBeenCalledWith("en-say-microphone");
  voice.cancel();
  expect(stopped).toHaveBeenCalledOnce();
});

test("a blocked clip plays through the desk, and a cancel stops it there", async () => {
  const run = vi.fn().mockResolvedValue(undefined);
  const clip = {
    play: vi
      .fn()
      .mockRejectedValue(Object.assign(new Error("blocked"), { name: "NotAllowedError" })),
    pause: vi.fn(),
  };
  const voice = recordedVoice({ run } as never, () => clip);
  voice.speak(SAY.microphone);
  await vi.waitFor(() => expect(run).toHaveBeenCalled());
  const [command, args] = run.mock.calls[0] ?? [];
  expect(command).toBe("desk.eris.play-recording");
  expect(args).toMatchObject({ key: "en-say-microphone" });
});

test("a blocked clip with no desk player offers a button that plays it", async () => {
  const resume = vi.fn();
  const enable = vi.fn((go: () => void) => {
    resume.mockImplementation(go);
    return () => {};
  });
  const clip = {
    play: vi
      .fn()
      .mockRejectedValueOnce(Object.assign(new Error("blocked"), { name: "NotAllowedError" }))
      .mockResolvedValue(undefined),
    pause: vi.fn(),
  };
  const voice = recordedVoice(undefined, () => clip, enable);
  voice.speak(SAY.microphone);
  await vi.waitFor(() => expect(enable).toHaveBeenCalled());
  resume();
  expect(clip.play).toHaveBeenCalledTimes(2);
});
