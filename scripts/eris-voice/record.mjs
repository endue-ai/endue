// Regenerate the shipped first-run lines with the pinned native Qwen engine and official 0.6B weights.
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, renameSync, rmSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { recordings } from "../../apps/onboarding/ui/recordings.js";

import { GREETING, TIMES } from "../../apps/onboarding/ui/script.js";

// The greeting follows authored caption cues. The following question can wait for an answer.
const starts = [
  ...GREETING.map(({ words }) => words[0].cap ?? words[0].at),
  TIMES.talk,
  TIMES.microphone,
];
const slots = new Map(
  [...GREETING.map(({ index }) => `greeting-${index}`), "talk"].map((key, i) => [
    key,
    ((starts[i + 1] - starts[i] - 60) / 1000).toString(),
  ]),
);

const [engine, model] = process.argv.slice(2);
if (!engine || !model)
  throw Error("Usage: node scripts/eris-voice/record.mjs <eris-voice> <model-dir>");
const out = fileURLToPath(new URL("../../apps/onboarding/ui/recordings/", import.meta.url));
mkdirSync(out, { recursive: true });
const stage = mkdtempSync(`${out}.record-`);
try {
  for (const [text, key] of recordings) {
    const file = `${out}${key}.wav`;
    const temp = `${stage}/${key}.wav`;
    execFileSync(engine, [model, "--render", temp, ...(slots.has(key) ? [slots.get(key)] : [])], {
      input: JSON.stringify({ text, lang: "en" }) + "\n",
      stdio: ["pipe", "ignore", "pipe"],
    });
    renameSync(temp, file);
    console.log(key);
  }
} finally {
  rmSync(stage, { recursive: true, force: true });
}
