#!/usr/bin/env node
// catalog-lint: the desk speaks six languages (ADR 0458), so every folder of message catalogs
// (`messages/<language>.json`, ADR 0250) has all of them, and each says what English says: the same
// ids, the same {parameters}, and the plural forms its language counts with. An app without a
// `messages` folder is not judged. A manifest's `title` is what its `titleMessage` says in English:
// an English desk reads no catalog for it.
//
//   node scripts/catalog-lint.mjs            check every folder (just check)
//   node scripts/catalog-lint.mjs de ja      only what is wrong with these languages
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";

export const ROOT = fileURLToPath(new URL("..", import.meta.url));
/** The desk's languages, English first: `LANGUAGES` of packages/bridge/src/messages.ts. */
export const LANGUAGES = ["en", "ko", "ja", "zh", "fr", "de"];
const DIRS = ["packages", "desktop/desk", "apps"];
const SKIP_DIRS = new Set(["node_modules", "dist", "vendor", "target"]);

/** Every folder named `messages` that holds a catalog, from `root` with forward slashes. */
export function folders(root = ROOT) {
  const found = [];
  const walk = (abs) => {
    for (const name of readdirSync(abs).sort()) {
      const path = join(abs, name);
      if (!statSync(path).isDirectory() || SKIP_DIRS.has(name) || name.startsWith(".")) continue;
      if (name === "messages" && LANGUAGES.some((l) => existsSync(join(path, `${l}.json`))))
        found.push(relative(root, path).split(sep).join("/"));
      else walk(path);
    }
  };
  for (const dir of DIRS) if (existsSync(join(root, dir))) walk(join(root, dir));
  return found;
}

const params = (text) => new Set([...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]));
const braces = (names) => [...names].sort().map((name) => `{${name}}`);

/** The plural forms `language` counts with: English one and other, Japanese only other. */
export function forms(language) {
  return new Intl.PluralRules(language).resolvedOptions().pluralCategories;
}

/** What is wrong with one message, against English's of the same id. */
function message(language, own, english) {
  const problems = [];
  const plural = typeof own !== "string";
  if (plural) {
    const needs = forms(language);
    const lacks = needs.filter((form) => !(form in own));
    const extra = Object.keys(own).filter((form) => !needs.includes(form));
    if (lacks.length) problems.push(`lacks the plural form ${lacks.join(", ")}`);
    if (extra.length) problems.push(`has the plural form ${extra.join(", ")}, never used`);
  } else if (typeof english !== "string" && forms(language).length > 1)
    problems.push(`is one text, but a plural in English: it needs ${forms(language).join(", ")}`);
  // A form for one may leave {count} out ("1 window"), so only `other` says all English's does.
  const says = (m) => params(typeof m === "string" ? m : (m.other ?? ""));
  const [mine, its] = [says(own), says(english)];
  const missing = [...its].filter((name) => !mine.has(name));
  if (missing.length) problems.push(`lacks ${braces(missing).join(", ")}`);
  const all = plural ? Object.values(own).flatMap((text) => [...params(text)]) : [...mine];
  const stray = [...new Set(all)].filter((name) => !its.has(name));
  if (stray.length) problems.push(`has ${braces(stray).join(", ")}, which English has not`);
  return problems;
}

/** What is wrong with `catalogs` (language to catalog) of `folder`, as sentences. */
export function check(folder, catalogs) {
  const problems = [];
  const en = catalogs.en ?? {};
  for (const language of LANGUAGES) {
    const file = `${folder}/${language}.json`;
    const catalog = catalogs[language];
    if (!catalog) {
      problems.push(`${file} is missing`);
      continue;
    }
    for (const id of Object.keys(en))
      if (!Object.hasOwn(catalog, id)) problems.push(`${file}: ${id} is missing`);
    for (const [id, own] of Object.entries(catalog))
      if (!Object.hasOwn(en, id)) problems.push(`${file}: ${id} is not in en.json`);
      else for (const why of message(language, own, en[id])) problems.push(`${file}: ${id} ${why}`);
  }
  for (const language of Object.keys(catalogs))
    if (!LANGUAGES.includes(language))
      problems.push(`${folder}/${language}.json is no language of the desk's`);
  return problems;
}

/** The catalogs of a folder, by file name. */
export function read(root, folder) {
  const names = readdirSync(join(root, folder)).filter((name) => name.endsWith(".json"));
  return Object.fromEntries(
    names.map((name) => [
      name.slice(0, -".json".length),
      JSON.parse(readFileSync(join(root, folder, name), "utf8")),
    ]),
  );
}

/** The titles of `manifest` that differ from their `titleMessage` in the English catalog. */
export function titles(file, manifest, en) {
  const named = [...(manifest.surfaces ?? []), ...(manifest.contributes?.commands ?? [])];
  return named
    .filter((it) => it.titleMessage && it.title !== en[it.titleMessage])
    .map((it) => {
      const message = JSON.stringify(en[it.titleMessage]) ?? "nothing";
      return `${file}: the title of ${it.id} is "${it.title}", its message is ${message} in en.json`;
    });
}

/** What is wrong with the titles of the apps' manifests under `root`. */
export function manifests(root = ROOT) {
  return readdirSync(join(root, "apps"))
    .sort()
    .flatMap((app) => {
      const file = `apps/${app}/app.json`;
      if (!existsSync(join(root, file))) return [];
      const manifest = JSON.parse(readFileSync(join(root, file), "utf8"));
      const en = join(root, "apps", app, manifest.messages ?? "messages", "en.json");
      return titles(file, manifest, existsSync(en) ? JSON.parse(readFileSync(en, "utf8")) : {});
    });
}

function main(only) {
  const found = folders();
  const problems = [
    ...found.flatMap((folder) => check(folder, read(ROOT, folder))),
    ...manifests(),
  ].filter((line) => !only.length || only.some((language) => line.includes(`/${language}.json`)));
  for (const problem of problems) console.error(`catalog-lint: ${problem}`);
  if (problems.length === 0)
    console.log(`catalog-lint: ${found.length} folders say the same in ${LANGUAGES.join(", ")}`);
  return problems.length === 0 ? 0 : 1;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1])
  process.exitCode = main(process.argv.slice(2));
