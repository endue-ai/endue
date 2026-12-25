// What a desk of 0.8.1 reads of this repository's own markets (#1987, ADR 0934). Desks up to that
// tag read an index as one strict document: a field they do not know, on the index or on any entry,
// or one entry they cannot read, and the whole market is refused, so every view, theme or design
// system of it is gone from their Settings › Market. A desk after it reads entry by entry and
// ignores fields it does not know, but the desks already out there do not. So market/views,
// market/themes and market/design-systems, and the bundles they list, keep to the schemas of that
// tag, frozen once under frozen-specs/desk-0.8.1 (#2000): its MarketIndex and AppBundle (desk-core
// marketplace.rs read_index and read_bundle at v0.8.1), its ThemeIndex (core_market.rs read_index)
// and its ThemeBundle (core_themes.rs parse). When no desk of that version is left to serve, freeze
// a later tag's schemas in a folder of their own and point VERSION at it.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { ROOT } from "./codegen/load.mjs";
import { frozenRules } from "./frozen-specs.mjs";

const VERSION = "0.8.1";

/** The frozen schemas, one validator per definition that desk reads a market by. */
function rules() {
  const { def, read } = frozenRules(VERSION);
  return {
    read,
    marketIndex: def("market/v0/market", "MarketIndex"),
    appBundle: def("market/v0/market", "AppBundle"),
    themeIndex: def("app/v0/theme-index", "ThemeIndex"),
    themeBundle: def("app/v0/theme", "ThemeBundle"),
  };
}

const said = (validate) => JSON.stringify(validate.errors?.slice(0, 3));
const read = (path) => JSON.parse(readFileSync(path, "utf8"));

/** A market folder of this checkout: its index, and every bundle it lists by its url. */
function market(folder, list) {
  const dir = join(ROOT, "market", folder);
  const index = read(join(dir, "index.json"));
  const bundles = index[list].map((entry) => ({ entry, bundle: read(join(dir, entry.url)) }));
  return { index, bundles };
}

describe(`market-compat: what a desk of ${VERSION} reads of this repository's markets`, () => {
  const frozen = rules();
  const views = market("views", "entries");
  const looks = [market("themes", "themes"), market("design-systems", "themes")];

  it("the frozen entries are strict and know no needs", () => {
    const entry = frozen.read("market/v0/market").$defs.MarketEntry;
    assert.equal(entry.properties.needs, undefined);
    assert.equal(entry.additionalProperties, false);
    const look = frozen.read("app/v0/theme-index").$defs.ThemeIndexEntry;
    assert.equal(look.properties.needs, undefined);
    assert.equal(look.additionalProperties, false);
  });

  it("market/views passes its MarketIndex, and every bundle its AppBundle", () => {
    assert.ok(views.index.entries.length > 0, "the views market lists views");
    assert.ok(frozen.marketIndex(views.index), said(frozen.marketIndex));
    for (const { entry, bundle } of views.bundles) {
      assert.ok(frozen.appBundle(bundle), `${entry.id}: ${said(frozen.appBundle)}`);
      assert.equal(bundle.manifest.id, entry.id);
    }
  });

  it("market/themes and market/design-systems pass its ThemeIndex, and every bundle its ThemeBundle", () => {
    for (const { index, bundles } of looks) {
      assert.ok(index.themes.length > 0, "the market lists looks");
      assert.ok(frozen.themeIndex(index), said(frozen.themeIndex));
      for (const { entry, bundle } of bundles) {
        assert.ok(frozen.themeBundle(bundle), `${entry.id}: ${said(frozen.themeBundle)}`);
        assert.equal(bundle.manifest.id, entry.id);
      }
    }
  });

  it("refuses what that desk could not read", () => {
    const [first] = views.index.entries;
    const unknown = { ...views.index, entries: [{ ...first, rating: 5 }] };
    assert.equal(frozen.marketIndex(unknown), false, "an entry field newer than the desk");
    const needs = { ...views.index, entries: [{ ...first, needs: ["permissions"] }] };
    assert.equal(frozen.marketIndex(needs), false, "needs, which the desk does not know");
    const top = { ...views.index, generated: "2026-12-24" };
    assert.equal(frozen.marketIndex(top), false, "an index field newer than the desk");
    const [{ bundle }] = views.bundles;
    const later = { ...bundle, manifest: { ...bundle.manifest, notes: "a field it never knew" } };
    assert.equal(frozen.appBundle(later), false, "a manifest field newer than the desk");
    const [{ index, bundles }] = looks;
    const theme = { ...index, themes: [{ ...index.themes[0], needs: ["preview"] }] };
    assert.equal(frozen.themeIndex(theme), false, "needs on a theme");
    const look = bundles[0].bundle;
    const newer = { ...look, manifest: { ...look.manifest, notes: "a field it never knew" } };
    assert.equal(frozen.themeBundle(newer), false, "a theme manifest field newer than the desk");
  });
});
