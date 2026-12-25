// The view engines name the view on every call they make for one (ADR 0948). desk.views and
// desk.universal draw views others write, and the core checks each such call against that view:
// one that names none is refused. This reads the engines' sources and fails on a call of a view
// method, or of the SDK's paths to one, that does not name the view, so a new call cannot leave it out,
// and on a call that is neither a view method nor on the engine's own list, so a new method is seen.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { VIEW_METHODS } from "../packages/app-sdk/src/testing/view-engines.ts";

const root = join(import.meta.dirname, "..");
const ENGINES = ["apps/views/ui", "apps/universal/ui"];
/** How a call reaches one: the bridge itself, or the SDK's paths to a view method. */
const CALLS = [
  { name: "bridge.call", pattern: /\bbridge\s*\.\s*call\(/g, method: true },
  { name: "data", pattern: /\bdata\s*\.\s*(?:query|get|subscribe)\(/g },
  { name: "commands.run", pattern: /\bcommands\s*\.\s*run\(/g },
  { name: "universal.load", pattern: /\buniversal\s*\.\s*load\(/g },
  { name: "universal.open", pattern: /\buniversal\s*\.\s*open\(/g },
];
/** What the engines may call that is not made for a view: their own views, store, connectors and
 * permissions, and the SDK's page parts. A method outside these and the view methods fails below. */
const OWN_METHODS = new Set([
  "view.get",
  "view.list",
  "view.save",
  "store.get",
  "store.set",
  "connector.list",
  "connector.sync",
  "perm.request",
]);
const VIEW_PATHS = new Set([
  "data.query",
  "data.get",
  "data.subscribe",
  "commands.run",
  "universal.load",
  "universal.open",
]);
const OWN_PATHS = new Set(["views", "perm", "commands.on", "surface", "messages", "bridge"]);
/** The SDK's loader of a universal view's sources: what it reads, it reads for the view. */
const LOADER = ["packages/app-sdk/src/universal-load.ts", "packages/app-sdk/src/universal.ts"];

/** A file's text without its comments, which name calls without making them. */
const code = (path) => readFileSync(join(root, path), "utf8").replace(/^\s*(?:\/\/|\*).*$/gm, "");
const sources = () =>
  ENGINES.flatMap((folder) =>
    readdirSync(join(root, folder))
      .filter((f) => f.endsWith(".js"))
      .map((f) => `${folder}/${f}`),
  );

/** A call's own text, from its open parenthesis to the one that closes it. */
function argsOf(text, open) {
  let depth = 0;
  for (let i = open; i < text.length; i++) {
    const c = text[i];
    if (c === "(") depth++;
    else if (c === ")" && --depth === 0) return text.slice(open + 1, i);
  }
  return text.slice(open + 1);
}
/** Every call in the engines' sources that reaches a view method, with whether it names a view. */
function calls() {
  const found = [];
  for (const path of sources()) {
    const text = code(path);
    for (const { name, pattern, method } of CALLS)
      for (const match of text.matchAll(pattern)) {
        const args = argsOf(text, match.index + match[0].length - 1);
        const called = method ? /^\s*"([^"]+)"/.exec(args)?.[1] : undefined;
        if (method && !VIEW_METHODS.has(called ?? "")) continue;
        // The second argument of a load names whom it is made for; elsewhere a `view` key does.
        const names = name === "universal.load" ? /,\s*\S/.test(args) : /\bview\b/.test(args);
        found.push({ path, call: called ?? name, names });
      }
  }
  return found;
}

test("every call the engines make for a view names that view", () => {
  const all = calls();
  // The check reads what it should: both engines reach the bridge this way.
  for (const folder of ENGINES)
    assert.ok(
      all.some((one) => one.path.startsWith(folder)),
      `no call found in ${folder}: the check reads nothing`,
    );
  const unnamed = all.filter((one) => !one.names).map((one) => `${one.path}: ${one.call}`);
  assert.deepEqual(unnamed, [], "name the view this call is made for (ADR 0948)");
});

test("the engines and the SDK's loader call only view methods and their own list", () => {
  const strays = [];
  for (const path of [...sources(), ...LOADER]) {
    const text = code(path);
    for (const match of text.matchAll(/\.call\(\s*"([a-z]+\.[a-z.-]+)"/g)) {
      const method = match[1] ?? "";
      if (!VIEW_METHODS.has(method) && !OWN_METHODS.has(method)) strays.push(`${path}: ${method}`);
    }
    if (LOADER.includes(path)) continue;
    for (const match of text.matchAll(/\bctx\s*\.\s*(\w+)\s*\.\s*(\w+)\(/g)) {
      const called = `${match[1]}.${match[2]}`;
      if (!VIEW_PATHS.has(called) && !OWN_PATHS.has(match[1] ?? "") && !OWN_PATHS.has(called))
        strays.push(`${path}: ctx.${called}`);
    }
  }
  assert.deepEqual(
    strays,
    [],
    "a view method names the view (VIEW_METHODS); anything else is the engine's own",
  );
  // The lists read what they should: the loader reaches files and addresses for its views.
  assert.ok(LOADER.some((path) => /\.call\(\s*"fs\.read"/.test(code(path))));
});

test("the check finds a call that names no view", () => {
  const text = 'ctx.bridge.call("fs.read", { path, scope }); ctx.data.query(q, { view });';
  const at = text.indexOf("(");
  assert.equal(/\bview\b/.test(argsOf(text, at)), false);
  const next = text.indexOf("query(") + "query".length;
  assert.equal(/\bview\b/.test(argsOf(text, next)), true);
});
