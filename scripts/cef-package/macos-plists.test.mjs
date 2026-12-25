// ADR 0844: neither the desk nor its CEF helpers turn on LSFileQuarantineEnabled. With it macOS
// quarantines every file a desk process writes, every program the desk starts (a coding agent, a
// terminal's shell) inherits that, and Gatekeeper stops the libraries and tools they write and load.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { it } from "node:test";
import { helperApps, helperPlist, PACKAGER, shared } from "./config.mjs";

const QUARANTINE = /LSFileQuarantineEnabled/u;
const base = JSON.parse(readFileSync(join(PACKAGER, "packager.json"), "utf8"));
/** A plist's keys and values, its comments (which may name the key to explain its absence) left out. */
const keys = (text) => text.replace(/<!--[\s\S]*?-->/gu, "");

it("turns file quarantine on for neither the app nor any of its CEF helpers", () => {
  const merged = shared(base).macos.infoPlistPath;
  assert.equal(merged, join(PACKAGER, "macos/Info.plist"), "the plist cargo-packager merges");
  const main = keys(readFileSync(merged, "utf8"));
  assert.doesNotMatch(main, QUARANTINE);
  assert.match(main, /<key>NSMicrophoneUsageDescription<\/key>/u, "the app's keys are read");
  const template = readFileSync(join(PACKAGER, "macos/helper.plist"), "utf8");
  const helpers = helperApps(base.identifier);
  assert.equal(helpers.length, 5);
  for (const helper of helpers) {
    const plist = keys(helperPlist(template, { ...helper, version: "0.5.0", minimum: "13.0" }));
    assert.doesNotMatch(plist, QUARANTINE, helper.name);
    assert.match(plist, /<key>LSUIElement<\/key>/u, helper.name);
  }
});

// ADR 0984: the app holds no language folder, so without the key macOS tells it every other app's name
// in English, and "계산기 열어 줘" finds no app of that name.
it("lets macOS name other apps to the desk in the person's language", () => {
  const main = keys(readFileSync(shared(base).macos.infoPlistPath, "utf8"));
  assert.match(main, /<key>CFBundleAllowMixedLocalizations<\/key>\s*<true\/>/u);
});
