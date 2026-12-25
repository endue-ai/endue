// The schemas of a desk tag, frozen once for every check that reads by them (#2000): what a desk
// of that version reads of this repository's markets (market-compat.test.mjs) and of a release's
// official apps (release-apps-compat.test.mjs). Each folder holds what those readers need and
// nothing else: every schema loads, every reference among them resolves, and each file is reached
// from a definition one of them reads.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { frozenDir, frozenFiles, frozenRules, READS, VERSIONS } from "./frozen-specs.mjs";

/** The `$ref`s of a schema document that name another document, resolved against its `$id`. */
function referred(doc) {
  const refs = [];
  const walk = (value) => {
    if (Array.isArray(value)) value.forEach(walk);
    else if (value && typeof value === "object")
      for (const [key, inner] of Object.entries(value)) {
        if (key === "$ref" && typeof inner === "string" && !inner.startsWith("#"))
          refs.push(new URL(inner, doc.$id).href.split("#")[0]);
        else walk(inner);
      }
  };
  walk(doc);
  return refs;
}

const BASE = "https://endue.ai/specs/";

describe("frozen-specs: one copy of a desk tag's schemas", () => {
  it("freezes 0.8.1, the version both checks serve", () => {
    assert.deepEqual(VERSIONS, ["0.8.1"]);
  });

  for (const version of VERSIONS) {
    const files = frozenFiles(version);
    const docs = new Map(
      files.map((path) => [path, JSON.parse(readFileSync(join(frozenDir(version), path), "utf8"))]),
    );

    it(`${version}: every schema says where it is, and every reference among them resolves`, () => {
      assert.ok(files.length > 0);
      for (const [path, doc] of docs) {
        assert.equal(doc.$id, `${BASE}${path}`, path);
        for (const ref of referred(doc))
          assert.ok(docs.has(ref.slice(BASE.length)), `${path} refers to ${ref}, not frozen`);
      }
      const rules = frozenRules(version);
      for (const [reader, defs] of Object.entries(READS))
        for (const [doc, name] of defs)
          assert.equal(typeof rules.def(doc, name), "function", `${reader}: ${doc} ${name}`);
    });

    it(`${version}: each file is one the market check or the release check reads`, () => {
      const reached = new Set();
      const reach = (path) => {
        if (reached.has(path)) return;
        reached.add(path);
        for (const ref of referred(docs.get(path) ?? {})) reach(ref.slice(BASE.length));
      };
      for (const defs of Object.values(READS))
        for (const [doc] of defs) reach(`${doc}.schema.json`);
      assert.deepEqual(
        files.filter((path) => !reached.has(path)),
        [],
        "frozen, read by neither",
      );
    });
  }
});
