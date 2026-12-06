// Regenerate the shipped first-run lines, in every language the first run speaks, with the pinned
// native Qwen engine and the official 0.6B weights: Aiden, Eris's voice (ADR 0446). A line with a
// name in it is recorded without the name.
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { keyOf, LANGUAGES, RECORDED } from "../../apps/onboarding/ui/recordings.js";
import { GREETING, TIMES } from "../../apps/onboarding/ui/script.js";
import { catalogWords, setWords, t } from "../../apps/onboarding/ui/words.js";

// The greeting's lines follow their authored slots: a clip longer than its slot is fitted into it.
const starts = [...GREETING.map(({ at }) => at), TIMES.microphone];
const slots = new Map(
  GREETING.map(({ id }, i) => [id, ((starts[i + 1] - starts[i] - 60) / 1000).toString()]),
);

const [engine, model, ...only] = process.argv.slice(2);
if (!engine || !model)
  throw Error("Usage: node scripts/eris-voice/record.mjs <eris-voice> <model-dir> [lang...]");
const catalog = (lang) =>
  JSON.parse(readFileSync(new URL(`../../apps/onboarding/messages/${lang}.json`, import.meta.url)));
const out = fileURLToPath(new URL("../../apps/onboarding/ui/recordings/", import.meta.url));
mkdirSync(out, { recursive: true });
const languages = only.length ? only : LANGUAGES;
const stage = mkdtempSync(`${out}.record-`);
try {
  for (const lang of languages) {
    setWords(catalogWords(catalog(lang), catalog("en")), lang);
    for (const id of RECORDED) {
      const key = keyOf(lang, id);
      const temp = `${stage}/${key}.wav`;
      execFileSync(engine, [model, "--render", temp, ...(slots.has(id) ? [slots.get(id)] : [])], {
        input: `${JSON.stringify({ text: t(id), lang })}\n`,
        stdio: ["pipe", "ignore", "pipe"],
      });
      renameSync(temp, `${out}${key}.wav`);
      console.log(key);
    }
  }
  // Recordings of lines the first run no longer says go.
  const kept = new Set(LANGUAGES.flatMap((lang) => RECORDED.map((id) => `${keyOf(lang, id)}.wav`)));
  for (const file of readdirSync(out)) {
    if (file.endsWith(".wav") && !kept.has(file)) rmSync(`${out}${file}`);
  }
} finally {
  rmSync(stage, { recursive: true, force: true });
}
