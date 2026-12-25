import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { lstatSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const dictionary = "specs/init/migrations/app-names-v0.json";
const earlier = JSON.parse(readFileSync(join(root, dictionary), "utf8"));
const spellings = [earlier.one, ...earlier.otherSpellings];
const terms = new RegExp(
  spellings.map((word) => word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|"),
  "iu",
);

const viteConfigs = new Set([
  "packages/runtime/dev/vite.config.ts",
  "packages/runtime/e2e/vite.config.ts",
  "packages/ui/vite.config.ts",
]);
const vendorSources = new Set([
  "apps/database/ui/vendor/editor/editor-component.mjs",
  "apps/database/ui/vendor/libpg-query.mjs",
  "apps/notes/ui/vendor/editor/editor-component.mjs",
]);

const keptFolders = new Set([
  "crates/desk-core/src/local_agents/needs.rs",
  "crates/desk-core/tests/confine_runs.rs",
]);

const historicCommits = new Set([
  "2120e95a0b73b41637d64762e32fa3e9ece3d01c",
  "3cc4474fe23a7c4d406eec42cbb224440a634d83",
  "c4ae209323f37bd3356c0c142dcf1271d42d99ee",
  "d411bac7d51a9a0aba1c607f7463dc529c435508",
]);

/** External identifiers and historical paths must remain byte-for-byte usable by their owners. */
function external(path, line) {
  const trimmed = line.trim();
  if (viteConfigs.has(path)) {
    return (
      trimmed.startsWith(`${earlier.many}: [`) && !terms.test(trimmed.slice(earlier.many.length))
    );
  }
  // macOS's loadable bundle extension, among the file kinds computer use never opens.
  if (path === "crates/desk-computer/src/open.rs") return trimmed === `"${earlier.one}",`;
  // The folder of Claude Code and Codex for the extensions they install, by the name they read, kept in
  // their confined runs.
  if (keptFolders.has(path)) return trimmed === `"${earlier.many}",`;
  // LiveKit's package, by the name it has.
  if (path === "docs/adr/0880-an-on-device-model-may-say-when-the-persons-line-has-ended.md")
    return /^LiveKit's `livekit-\w+-turn-detector` package\b/.test(trimmed);
  // CodeMirror's class, by the name its package gives it.
  if (path === "apps/database/ui/editor/lexing.js")
    return /^View\w+ as EditorExtension,$/.test(trimmed);
  if (path === "scripts/vendor-codemirror.mjs")
    return /^'\s+View\w+ as EditorExtension \} from "@codemirror\/view";',$/.test(trimmed);
  if (path === ".gitleaksignore") {
    const [commit, filename, rule, row] = line.split(":");
    return (
      historicCommits.has(commit) &&
      filename.startsWith(`${earlier.many}/`) &&
      ["generic-api-key", "curl-auth-user"].includes(rule) &&
      /^\d+$/.test(row ?? "")
    );
  }
  if (path === "pnpm-lock.yaml") {
    return /^\s+'?(?:@jsep-[^/]+\/(?:assignment|regex|ternary)|@rolldown\/\w+utils|@rollup\/(?:\w+utils|\w+-commonjs)|loglevel-[\w-]+-prefix)['@:]/.test(
      line,
    );
  }
  return false;
}

test("tracked paths and first-party text use the app vocabulary", () => {
  const paths = execFileSync("git", ["ls-files", "-z"], {
    cwd: root,
    encoding: "utf8",
    maxBuffer: 16 * 1024 * 1024,
  });
  const failures = [];
  for (const path of paths.split("\0").filter(Boolean)) {
    if (terms.test(path)) failures.push(path);
    if (path === dictionary || path === "brand/LICENSE" || vendorSources.has(path)) continue;
    const file = join(root, path);
    if (!lstatSync(file).isFile()) continue;
    const bytes = readFileSync(file);
    if (bytes.includes(0)) {
      if (/^apps\/(?:archives|formats)\/tests\/(?:[^/]+\/)*fixtures\//.test(path)) {
        if (terms.test(bytes.toString("utf8"))) failures.push(path);
      }
      continue;
    }
    const body = bytes.toString("utf8");
    if (!terms.test(body)) continue;
    for (const [index, line] of body.split("\n").entries()) {
      if (terms.test(line) && !external(path, line)) failures.push(`${path}:${index + 1}`);
    }
  }
  assert.deepEqual(failures, []);
});
