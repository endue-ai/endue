#!/usr/bin/env node
// catalog-lint: the desk speaks six languages (ADR 0458), so every folder of message catalogs
// (`messages/<language>.json`, ADR 0250, or where a manifest's `messages` says) has all of them, and
// so has a catalog in parts (`en/<part>.json` and a folder beside it per language, ADR 0366). Each
// says what English says: the same ids, the same {parameters}, and the plural forms its language
// counts with. An app without a catalog is not judged. A manifest's `title` is what its
// `titleMessage` says in English: an English desk reads no catalog for it. An app with a catalog names
// every window and command of its own that way, so none is left in English.
//
//   node scripts/catalog-lint.mjs            check every folder (just check)
//   node scripts/catalog-lint.mjs de ja      only what is wrong with these languages
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";

export const ROOT = fileURLToPath(new URL("..", import.meta.url));
/** The desk's languages, English first: `LANGUAGES` of packages/bridge/src/messages.ts. */
export const LANGUAGES = ["en", "ko", "ja", "zh", "fr", "de"];
const DIRS = ["packages", "desktop/desk", "apps", "crates"];
const SKIP_DIRS = new Set(["node_modules", "dist", "vendor", "target"]);

/** Every folder under `root` that `is` one, by its path from there with forward slashes. */
function dirs(root, is) {
  const found = [];
  const walk = (abs) => {
    for (const name of readdirSync(abs).sort()) {
      const path = join(abs, name);
      if (!statSync(path).isDirectory() || SKIP_DIRS.has(name) || name.startsWith(".")) continue;
      if (is(path, name)) found.push(relative(root, path).split(sep).join("/"));
      else walk(path);
    }
  };
  for (const dir of DIRS) if (existsSync(join(root, dir))) walk(join(root, dir));
  return found;
}

const jsons = (path) =>
  existsSync(path) && statSync(path).isDirectory()
    ? readdirSync(path).filter((name) => name.endsWith(".json"))
    : [];

/** The apps' manifests under `root`, by the folder of each app. */
const apps = (root) =>
  (existsSync(join(root, "apps")) ? readdirSync(join(root, "apps")).sort() : [])
    .map((app) => [`apps/${app}`, join(root, "apps", app, "app.json")])
    .filter(([, file]) => existsSync(file))
    .map(([app, file]) => [app, JSON.parse(readFileSync(file, "utf8"))]);

/** Every folder of catalogs: one named `messages` that holds any, and each a manifest names. */
export function folders(root = ROOT) {
  const named = apps(root)
    .filter(([, manifest]) => manifest.messages)
    .map(([app, manifest]) => `${app}/${manifest.messages}`);
  const found = dirs(
    root,
    (path, name) =>
      name === "messages" && LANGUAGES.some((l) => existsSync(join(path, `${l}.json`))),
  );
  return [...new Set([...found, ...named])];
}

/** Every folder of a catalog in parts: one whose `en` folder holds JSON files. */
export const partFolders = (root = ROOT) =>
  dirs(root, (path) => jsons(join(path, "en")).length > 0);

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

/** What is wrong with `catalogs` (language to catalog) of `folder`, or of its `part`, as sentences. */
export function check(folder, catalogs, part = "") {
  const problems = [];
  const en = catalogs.en ?? {};
  const fileOf = (language) => `${folder}/${part ? `${language}/${part}` : language}.json`;
  for (const language of LANGUAGES) {
    const file = fileOf(language);
    const catalog = catalogs[language];
    if (!catalog) {
      problems.push(`${file} is missing`);
      continue;
    }
    for (const id of Object.keys(en))
      if (!Object.hasOwn(catalog, id)) problems.push(`${file}: ${id} is missing`);
    for (const [id, own] of Object.entries(catalog))
      if (!Object.hasOwn(en, id))
        problems.push(`${file}: ${id} is not in ${part ? `en/${part}` : "en"}.json`);
      else for (const why of message(language, own, en[id])) problems.push(`${file}: ${id} ${why}`);
  }
  for (const language of Object.keys(catalogs))
    if (!LANGUAGES.includes(language))
      problems.push(`${fileOf(language)} is no language of the desk's`);
  return problems;
}

/** What is wrong with a catalog in parts: each part checked on its own. */
export function checkParts(root, folder) {
  const languages = readdirSync(join(root, folder)).filter(
    (name) => LANGUAGES.includes(name) && jsons(join(root, folder, name)).length > 0,
  );
  const files = new Set(languages.flatMap((language) => jsons(join(root, folder, language))));
  return [...files].sort().flatMap((file) => {
    const catalogs = languages
      .map((language) => [language, join(root, folder, language, file)])
      .filter(([, path]) => existsSync(path))
      .map(([language, path]) => [language, JSON.parse(readFileSync(path, "utf8"))]);
    return check(folder, Object.fromEntries(catalogs), file.slice(0, -".json".length));
  });
}

/** The catalogs of a folder, by file name. */
export function read(root, folder) {
  return Object.fromEntries(
    jsons(join(root, folder)).map((name) => [
      name.slice(0, -".json".length),
      JSON.parse(readFileSync(join(root, folder, name), "utf8")),
    ]),
  );
}

/** The windows and commands of `manifest` whose title no message of the English catalog says. */
export function titles(file, manifest, en) {
  const named = [...(manifest.surfaces ?? []), ...(manifest.contributes?.commands ?? [])];
  return named
    .filter(
      (it) => it.title && (it.titleMessage ? it.title !== en[it.titleMessage] : manifest.messages),
    )
    .map((it) => {
      const title = `${file}: the title of ${it.id} is "${it.title}"`;
      if (!it.titleMessage) return `${title}, which has no titleMessage`;
      return `${title}, its message is ${JSON.stringify(en[it.titleMessage]) ?? "nothing"} in en.json`;
    });
}

/** What is wrong with the titles of the apps' manifests under `root`. */
export function manifests(root = ROOT) {
  return apps(root).flatMap(([app, manifest]) => {
    const en = join(root, app, manifest.messages ?? "messages", "en.json");
    const catalog = existsSync(en) ? JSON.parse(readFileSync(en, "utf8")) : {};
    return titles(`${app}/app.json`, manifest, catalog);
  });
}

function main(only) {
  const found = folders();
  const parted = partFolders();
  const about = (line, language) => new RegExp(`/${language}(?:\\.json|/)`).test(line);
  const problems = [
    ...found.flatMap((folder) => check(folder, read(ROOT, folder))),
    ...parted.flatMap((folder) => checkParts(ROOT, folder)),
    ...manifests(),
  ].filter((line) => !only.length || only.some((language) => about(line, language)));
  for (const problem of problems) console.error(`catalog-lint: ${problem}`);
  const count = found.length + parted.length;
  if (problems.length === 0)
    console.log(`catalog-lint: ${count} folders say the same in ${LANGUAGES.join(", ")}`);
  return problems.length === 0 ? 0 : 1;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1])
  process.exitCode = main(process.argv.slice(2));
