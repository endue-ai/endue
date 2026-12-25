// A connection's environment tag as the person reads it; the tag itself stays the same in every
// language. No DOM.

import { t } from "./strings/index.js";

const WORDS = /** @type {Record<string, string>} */ ({
  none: "connections.tagNone",
  development: "connections.tagDevelopment",
  staging: "connections.tagStaging",
  production: "connections.tagProduction",
});

export const tagWord = (/** @type {string} */ tag) => t(WORDS[tag] ?? tag);
