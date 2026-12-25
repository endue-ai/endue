// An app's page does not draw its window's title a second time. The window's title bar names the
// app; a page headed by the same name said it twice, one right under the other ("Mail", and under
// it "Mail"). Such a title stays in the page for those who read it by its headings, and is not
// drawn (`.sr-only`, base.css). A title that says something else (the note's name, the month, the
// file open) is content, and is drawn.
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

const ROOT = join(import.meta.dirname, "..");
const APPS = join(ROOT, "apps");

/** The key of the words an app's window is titled with, from its manifest. */
function windowTitle(app) {
  const manifest = JSON.parse(readFileSync(join(APPS, app, "app.json"), "utf8"));
  return manifest.surfaces?.[0]?.titleMessage;
}

/** An app's page title as its markup writes it: its classes and the key of its words, when it names one. */
function pageTitle(app) {
  const file = join(APPS, app, "ui/index.html");
  if (!existsSync(file)) return undefined;
  const tag = /<h1\b[^>]*\bdesk-header-title\b[^>]*>/.exec(readFileSync(file, "utf8"))?.[0];
  if (!tag) return undefined;
  const classes = (/\bclass="([^"]*)"/.exec(tag)?.[1] ?? "").split(/\s+/);
  const key = /\bdata-(?:t|word)="([^"]*)"/.exec(tag)?.[1];
  return { classes, key };
}

/** The same words by another key: the catalog says of both what the window's title says. */
function sameWords(app, key, title) {
  const catalog = join(APPS, app, "messages/en.json");
  if (!existsSync(catalog)) return key === title;
  const words = JSON.parse(readFileSync(catalog, "utf8"));
  return key === title || (words[key] !== undefined && words[key] === words[title]);
}

const apps = readdirSync(APPS).filter((app) => existsSync(join(APPS, app, "app.json")));

test("a page title that only repeats its window's title is not drawn", () => {
  const repeated = [];
  const drawn = [];
  for (const app of apps) {
    const title = windowTitle(app);
    const page = pageTitle(app);
    if (!title || !page?.key || !sameWords(app, page.key, title)) continue;
    repeated.push(app);
    if (!page.classes.includes("sr-only")) drawn.push(app);
  }
  assert.deepEqual(drawn, [], `these pages draw their window's title again: ${drawn.join(", ")}`);
  // The rule finds the pages it is about: were none found, it would hold for nothing.
  for (const app of ["mail", "chat", "permissions", "memory", "network", "astronomy"]) {
    assert.ok(repeated.includes(app), `${app} was not read as repeating its window's title`);
  }
});

test("a page title that says something else is drawn", () => {
  // The note's name, the month on screen, the file that is open: set by the page, not the app's name.
  for (const app of ["notes", "calendar", "sheets", "reader", "images"]) {
    const page = pageTitle(app);
    assert.ok(page, `${app} has a page title`);
    assert.equal(page.classes.includes("sr-only"), false, `${app}'s title is content`);
  }
});

test("a hidden title is still a heading, with its words", () => {
  for (const app of apps) {
    const page = pageTitle(app);
    if (!page?.classes.includes("sr-only")) continue;
    assert.ok(page.classes.includes("desk-header-title"), app);
    assert.ok(page.key || app === "agents", `${app}'s hidden title names its words`);
  }
  // The rule that hides it leaves it to be read.
  const base = readFileSync(join(ROOT, "packages/ui/src/base.css"), "utf8");
  const rule = base.slice(
    base.indexOf(".sr-only {"),
    base.indexOf("}", base.indexOf(".sr-only {")),
  );
  assert.match(rule, /clip-path: inset\(50%\)/);
  assert.doesNotMatch(rule, /display:\s*none|visibility:\s*hidden/);
});
