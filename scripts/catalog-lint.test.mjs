import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import {
  check,
  checkParts,
  folders,
  forms,
  LANGUAGES,
  manifests,
  partFolders,
  ROOT,
  read,
  titles,
} from "./catalog-lint.mjs";

/** The same catalog in every language, with what `changed` gives a language instead. */
const all = (catalog, changed = {}) =>
  Object.fromEntries(LANGUAGES.map((language) => [language, changed[language] ?? catalog]));

test("every catalog of the desk and of its apps says what English says", () => {
  const found = folders();
  assert.ok(found.includes("packages/runtime/src/shell/messages"));
  assert.ok(found.includes("desktop/desk/shell/messages"));
  assert.ok(found.includes("apps/network/messages"));
  assert.ok(found.includes("crates/desk-core/messages"));
  assert.ok(found.includes("apps/database/ui/strings/manifest"));
  assert.deepEqual(
    found.flatMap((folder) => check(folder, read(ROOT, folder))),
    [],
  );
  assert.deepEqual(partFolders(), ["apps/database/ui/strings"]);
  assert.deepEqual(checkParts(ROOT, "apps/database/ui/strings"), []);
});

test("a manifest's title is its message in English", () => {
  assert.deepEqual(manifests(), []);
  const manifest = {
    surfaces: [{ id: "main", title: "Ports", titleMessage: "title" }],
    contributes: {
      commands: [
        { id: "a.open", title: "Open", titleMessage: "open" },
        { id: "a.gone", title: "Gone", titleMessage: "gone" },
        { id: "a.plain", title: "Plain" },
      ],
    },
  };
  assert.deepEqual(titles("app.json", manifest, { title: "Ports", open: "Open ports" }), [
    'app.json: the title of a.open is "Open", its message is "Open ports" in en.json',
    'app.json: the title of a.gone is "Gone", its message is nothing in en.json',
  ]);
});

test("an app with a catalog leaves no window and no command of its own in English", () => {
  const manifest = {
    messages: "messages",
    surfaces: [{ id: "main", title: "Welcome" }, { id: "bare" }],
    contributes: {
      commands: [
        { id: "a.open", title: "Open", titleMessage: "open" },
        { id: "a.plain", title: "Plain" },
      ],
    },
  };
  assert.deepEqual(titles("app.json", manifest, { open: "Open" }), [
    'app.json: the title of main is "Welcome", which has no titleMessage',
    'app.json: the title of a.plain is "Plain", which has no titleMessage',
  ]);
  // Without a catalog there is nothing to name it by: such an app is not judged.
  const { messages, ...plain } = manifest;
  assert.ok(messages);
  assert.deepEqual(titles("app.json", plain, { open: "Open" }), []);
});

test("the languages are the ones the desk speaks", () => {
  const source = readFileSync(join(ROOT, "packages/bridge/src/messages.ts"), "utf8");
  const listed = source.match(/LANGUAGES = (\[[^\]]+\])/)[1];
  assert.deepEqual(JSON.parse(listed), LANGUAGES);
});

test("a folder that lacks one of the languages fails", () => {
  const { de, ...rest } = all({ hello: "Hi" });
  assert.ok(de);
  assert.deepEqual(check("a/messages", rest), ["a/messages/de.json is missing"]);
  assert.match(check("a/messages", { ...all({}), es: {} })[0], /es\.json is no language/);
});

test("an id English has and another language lacks fails, and the other way round", () => {
  const catalogs = all({ a: "A", b: "B" }, { ja: { a: "ア" }, fr: { a: "A", b: "B", c: "C" } });
  assert.deepEqual(check("m", catalogs), [
    "m/ja.json: b is missing",
    "m/fr.json: c is not in en.json",
  ]);
});

test("a text has English's parameters, no fewer and no more", () => {
  const catalogs = all({ a: "{n} of {m}" }, { zh: { a: "{n}" }, de: { a: "{n} von {m} {x}" } });
  assert.deepEqual(check("m", catalogs), [
    "m/zh.json: a lacks {m}",
    "m/de.json: a has {x}, which English has not",
  ]);
});

test("a plural has the forms its language counts with; only other is enough for some", () => {
  assert.deepEqual(forms("ja"), ["other"]);
  assert.deepEqual(new Set(forms("fr")), new Set(["one", "many", "other"]));
  const two = { a: { one: "{count} window", other: "{count} windows" } };
  const fr = {
    a: { one: "{count} fenêtre", many: "{count} de fenêtres", other: "{count} fenêtres" },
  };
  const one = { a: "창 {count}개" };
  const good = all(two, { ko: one, ja: { a: { other: "{count}" } }, zh: one, fr });
  assert.deepEqual(check("m", good), []);
  assert.match(check("m", { ...good, fr: two })[0], /fr\.json: a lacks the plural form many/);
  assert.match(
    check("m", { ...good, ja: two })[0],
    /ja\.json: a has the plural form one, never used/,
  );
  assert.match(
    check("m", { ...good, de: one })[0],
    /de\.json: a is one text, but a plural in English/,
  );
});

test("the form for one may leave the count out, but says nothing of its own", () => {
  const en = { a: { one: "a window", other: "{count} windows" } };
  const ok = { ko: { a: "{count}" }, ja: { a: "{count}" }, zh: { a: "{count}" } };
  const fr = { a: { one: "une fenêtre", many: "{count}", other: "{count} fenêtres" } };
  assert.deepEqual(check("m", all(en, { ...ok, fr })), []);
  const stray = { a: { one: "{n} Fenster", other: "{count} Fenster" } };
  assert.deepEqual(check("m", all(en, { ...ok, fr, de: stray })), [
    "m/de.json: a has {n}, which English has not",
  ]);
});

test("folders reads the packages, the desk and the apps, not what they vendor", () => {
  const root = mkdtempSync(join(tmpdir(), "catalog-lint-"));
  for (const path of [
    "packages/runtime/src/shell/messages",
    "desktop/desk/shell/messages",
    "apps/ports/messages",
    "apps/ports/ui/vendor/x/messages",
    "packages/ui/node_modules/y/messages",
    "crates/desk-core/messages",
    "crates/desk-core/target/z/messages",
  ]) {
    mkdirSync(join(root, path), { recursive: true });
    writeFileSync(join(root, path, "en.json"), "{}");
  }
  for (const path of ["apps/mail/messages", "apps/notes/messages"])
    mkdirSync(join(root, path), { recursive: true });
  writeFileSync(join(root, "apps/notes/messages/ko.json"), "{}");
  assert.deepEqual(folders(root), [
    "packages/runtime/src/shell/messages",
    "desktop/desk/shell/messages",
    "apps/notes/messages",
    "apps/ports/messages",
    "crates/desk-core/messages",
  ]);
});

test("a folder a manifest names is read, whatever it is called", () => {
  const root = mkdtempSync(join(tmpdir(), "catalog-lint-"));
  mkdirSync(join(root, "apps/shop/ui/titles"), { recursive: true });
  writeFileSync(join(root, "apps/shop/app.json"), `{ "messages": "ui/titles" }`);
  assert.deepEqual(folders(root), ["apps/shop/ui/titles"]);
  assert.match(check("apps/shop/ui/titles", {})[0], /titles\/en\.json is missing/);
});

test("a catalog in parts has each part in every language", () => {
  const root = mkdtempSync(join(tmpdir(), "catalog-lint-"));
  const write = (path, catalog) => {
    mkdirSync(join(root, "apps/shop/words", path, ".."), { recursive: true });
    writeFileSync(join(root, "apps/shop/words", path), JSON.stringify(catalog));
  };
  for (const language of LANGUAGES) {
    write(`${language}/main.json`, { a: "A {n}" });
    write(`${language}/grid.json`, { b: "B" });
  }
  assert.deepEqual(partFolders(root), ["apps/shop/words"]);
  assert.deepEqual(checkParts(root, "apps/shop/words"), []);
  write("de/main.json", { a: "A" });
  write("fr/main.json", { a: "A {n}", c: "C" });
  write("ja/extra.json", {});
  rmSync(join(root, "apps/shop/words/ko/grid.json"));
  assert.deepEqual(checkParts(root, "apps/shop/words"), [
    "apps/shop/words/en/extra.json is missing",
    "apps/shop/words/ko/extra.json is missing",
    "apps/shop/words/zh/extra.json is missing",
    "apps/shop/words/fr/extra.json is missing",
    "apps/shop/words/de/extra.json is missing",
    "apps/shop/words/ko/grid.json is missing",
    "apps/shop/words/fr/main.json: c is not in en/main.json",
    "apps/shop/words/de/main.json: a lacks {n}",
  ]);
});
