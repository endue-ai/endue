import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import {
  check,
  folders,
  forms,
  LANGUAGES,
  manifests,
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
  assert.deepEqual(
    found.flatMap((folder) => check(folder, read(ROOT, folder))),
    [],
  );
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
  ]);
});
