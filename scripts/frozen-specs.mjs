// frozen-specs: the schemas of a desk tag, frozen once under frozen-specs/desk-<version>/specs and
// copied byte for byte (`git show v<version>:<path>`), for the checks that read this checkout's output
// as a desk of that version would (#2000): market-compat.test.mjs (this repository's markets, ADR
// 0934) and release-apps-compat.test.mjs (a release's official apps, ADR 0939). READS names the
// definitions each of them reads by; frozen-specs.test.mjs fails when a folder misses a schema those
// refer to or holds one neither reads. Node 22.
import { readdirSync, readFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import Ajv2020 from "ajv/dist/2020.js";

export const FROZEN = join(import.meta.dirname, "frozen-specs");

/** The desk versions frozen here, oldest first. */
export const VERSIONS = readdirSync(FROZEN, { withFileTypes: true })
  .filter((e) => e.isDirectory() && e.name.startsWith("desk-"))
  .map((e) => e.name.slice("desk-".length))
  .sort((a, b) => a.localeCompare(b, "en", { numeric: true }));

/** What each check reads by: a schema document under specs/, and a definition of it. */
export const READS = {
  market: [
    ["market/v0/market", "MarketIndex"],
    ["market/v0/market", "AppBundle"],
    ["app/v0/theme-index", "ThemeIndex"],
    ["app/v0/theme", "ThemeBundle"],
  ],
  release: [
    ["market/v0/market", "OfficialBundle"],
    ["update/v0/release", "ReleaseManifest"],
    ["app/v0/permission", "Permission"],
  ],
};

/** The folder holding desk `version`'s schemas, laid out as that tag's specs/. */
export const frozenDir = (version) => join(FROZEN, `desk-${version}`, "specs");

/** Desk `version`'s schema files, as paths under specs/ with forward slashes, sorted. */
export function frozenFiles(version) {
  const dir = frozenDir(version);
  const walk = (at) =>
    readdirSync(at, { withFileTypes: true }).flatMap((e) =>
      e.isDirectory() ? walk(join(at, e.name)) : [join(at, e.name)],
    );
  return walk(dir)
    .map((file) => relative(dir, file).split(sep).join("/"))
    .sort();
}

/**
 * Desk `version`'s schemas, loaded together: `def(doc, name)` is the validator of one definition
 * (undefined where the tag has none), `read(doc)` the document as frozen.
 */
export function frozenRules(version) {
  const ajv = new Ajv2020({ strict: false, allErrors: true, validateFormats: false });
  const docs = new Map();
  for (const path of frozenFiles(version)) {
    const doc = JSON.parse(readFileSync(join(frozenDir(version), path), "utf8"));
    docs.set(path.replace(/\.schema\.json$/u, ""), doc);
    ajv.addSchema(doc);
  }
  return {
    def: (doc, name) => ajv.getSchema(`https://endue.ai/specs/${doc}.schema.json#/$defs/${name}`),
    read: (doc) => docs.get(doc),
  };
}
