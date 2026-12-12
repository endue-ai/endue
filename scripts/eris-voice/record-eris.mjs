// Render Eris's fixed lines (packages/runtime/src/eris/recorded.ts, ADR 0697) in her voice with the
// pinned native Qwen engine and the official 0.6B weights, as the first run's lines are (record.mjs):
// apps/eris/ui/recordings/<key>.wav, and lines.json with the words each clip says, which the runtime's
// test compares with the catalogs so a changed line is recorded again.
// Usage: node scripts/eris-voice/record-eris.mjs <eris-voice> <model-dir>
import { execFileSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { fileURLToPath } from "node:url";

// Kept in step with recorded.ts by its test (recorded.test.ts reads this list through lines.json).
const LINES = ["talk.nothing", "talk.refused", "talk.unheard", "talk.speechRefused", "talk.failed"];
const LANGUAGES = ["en", "ko"];
const clipKey = (lang, id) => `${lang}-eris-${id.replaceAll(".", "-")}`;

const [engine, model] = process.argv.slice(2);
if (!engine || !model)
  throw Error("Usage: node scripts/eris-voice/record-eris.mjs <eris-voice> <model-dir>");
const catalog = (lang) =>
  JSON.parse(
    readFileSync(
      new URL(`../../packages/runtime/src/eris/messages/${lang}.json`, import.meta.url),
      "utf8",
    ),
  );
const out = fileURLToPath(new URL("../../apps/eris/ui/recordings/", import.meta.url));
mkdirSync(out, { recursive: true });
const stage = mkdtempSync(`${out}.record-`);
const said = {};
try {
  for (const lang of LANGUAGES) {
    const words = catalog(lang);
    for (const id of LINES) {
      const text = words[`eris.${id}`];
      if (!text) throw Error(`No eris.${id} in ${lang}`);
      const key = clipKey(lang, id);
      const temp = `${stage}/${key}.wav`;
      execFileSync(engine, [model, "--render", temp], {
        input: `${JSON.stringify({ text, lang })}\n`,
        stdio: ["pipe", "ignore", "pipe"],
      });
      renameSync(temp, `${out}${key}.wav`);
      said[key] = text;
      console.log(key);
    }
  }
  writeFileSync(`${out}lines.json`, `${JSON.stringify(said, null, 2)}\n`);
  // Clips of lines she no longer says go.
  for (const file of readdirSync(out)) {
    if (file.endsWith(".wav") && !(file.slice(0, -4) in said)) rmSync(`${out}${file}`);
  }
} finally {
  rmSync(stage, { recursive: true, force: true });
}
