// Eris's recorded fixed lines (ADR 0697): every one ships as a WAV the shell's player can name, and
// each clip still says the words of the catalog; a changed line fails here until it is recorded again
// with `node scripts/eris-voice/record-eris.mjs <eris-voice> <model-dir>`.
import { readdirSync, readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { erisText } from "./copy";
import { clipKey, RECORDED_LANGUAGES, RECORDED_LINES, recordedClip } from "./recorded";

const dir = new URL("../../../../apps/eris/ui/recordings/", import.meta.url);
const said = JSON.parse(readFileSync(new URL("lines.json", dir), "utf8")) as Record<string, string>;
const keys = RECORDED_LANGUAGES.flatMap((lang) => RECORDED_LINES.map((id) => clipKey(lang, id)));

it("ships one mono 24 kHz WAV a line and language, and nothing else", () => {
  const wavs = readdirSync(dir).filter((file) => file.endsWith(".wav"));
  expect(wavs.sort()).toEqual(keys.map((key) => `${key}.wav`).sort());
  for (const key of keys) {
    expect(key).toMatch(/^[A-Za-z0-9-]{1,64}$/);
    const bytes = readFileSync(new URL(`${key}.wav`, dir));
    expect(bytes.toString("ascii", 8, 12)).toBe("WAVE");
    const format = bytes.indexOf(Buffer.from("fmt ")) + 8;
    expect(bytes.readUInt16LE(format + 2)).toBe(1);
    expect(bytes.readUInt32LE(format + 4)).toBe(24000);
    expect(bytes.length).toBeGreaterThan(24000);
  }
});

it("each clip says the line as the catalog has it now", () => {
  for (const lang of RECORDED_LANGUAGES) {
    for (const id of RECORDED_LINES) {
      expect(said[clipKey(lang, id)], `${lang} ${id}`).toBe(erisText(lang, id));
    }
  }
  expect(Object.keys(said).sort()).toEqual([...keys].sort());
});

it("finds a clip only for its exact words in its language", () => {
  expect(recordedClip(erisText("ko", "talk.refused"), "ko")).toBe("ko-eris-talk-refused");
  expect(recordedClip(erisText("en", "talk.refused"), "ko")).toBeUndefined();
  expect(recordedClip(erisText("fr", "talk.refused"), "fr")).toBeUndefined();
  expect(recordedClip("Hello", "en")).toBeUndefined();
});
