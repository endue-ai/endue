// A recorded line lasts as long as her recording (voice-line.js): its words spread over her voice,
// and it stays until she has said it, so the next line waits for her breath.
import { expect, test } from "vitest";
import { CLIPS } from "../ui/recordings/clips.js";
import { SAY } from "../ui/script.js";
import { lineTimes, MS_PER_CHAR } from "../ui/voice-line.js";
import { useWords } from "./words";

test("a recorded line takes its recording's time, in Korean as in English", () => {
  for (const lang of ["en", "ko"] as const) {
    useWords(lang);
    const clip = CLIPS[`${lang}-say-world`];
    const line = lineTimes(SAY.world, 1000, {});
    expect(line.recorded).toBe(true);
    expect(line.spoken[0]?.at).toBe(1000 + clip.start);
    // It leaves only after she has said it, with a breath.
    expect(line.out).toBeGreaterThan(1000 + clip.end);
    // A line given a shorter stay still stays until her voice ends.
    expect(lineTimes(SAY.world, 1000, { out: 1500 }).out).toBe(1000 + clip.end + 300);
  }
  useWords("en");
});

test("a line with no recording spreads at speaking speed, and one that stays has no end", () => {
  const text = "Words that were never recorded";
  const line = lineTimes(text, 0, {});
  expect(line.recorded).toBe(false);
  expect(line.spoken.at(-1)?.at).toBeLessThan(text.length * MS_PER_CHAR);
  expect(lineTimes(SAY.world, 0, { stay: true }).out).toBeNull();
  expect(lineTimes(SAY.world, 0, { speak: false }).recorded).toBe(false);
});
