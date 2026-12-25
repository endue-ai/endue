// The modules two apps each hold a copy of. An app's page loads the scripts of its own folder and the
// desk's kit, never another app's, so a rule both need is in both, and it has to stay one rule.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const COPIES = {
  "what hides a secret from the brain": [
    "apps/docker-studio/ui/masked.js",
    "apps/git-studio/ui/masked.js",
  ],
};

for (const [rule, [first, ...others]] of Object.entries(COPIES)) {
  test(`${rule} is one rule in every app that holds it`, () => {
    const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
    for (const other of others) assert.equal(read(other), read(first), `${other} is ${first}`);
  });
}
