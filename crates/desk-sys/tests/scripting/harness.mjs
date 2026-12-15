// Runs one of the desk's JXA scripts (crates/desk-sys/src/scripting) in Node against fake apps, as
// osascript would run it on macOS: `run` gets the params as its one argument and what it returns
// is printed. JXA's `Application(id)` answers the app the fixture holds under that bundle id; each
// of its properties is called as JXA calls one (`tab.name()`), arrays are elements
// (`window.tabs()`), and `{ "$error": -1728 }` throws the Apple Event error with that number.
// `whose` filters elements by `{ property: value }` or `{ property: { _contains: text } }`, and
// each call that sets something records it under `calls`, printed to stderr.
//
// usage: node harness.mjs <script file> <fixture file> <params JSON>
import { readFileSync } from "node:fs";

const [sourcePath, fixturePath, params] = process.argv.slice(2);
const source = readFileSync(sourcePath, "utf8");
const fixture = JSON.parse(readFileSync(fixturePath, "utf8"));
const calls = [];

function aeError(number) {
  const e = new Error(`Apple Event error ${number}`);
  e.errorNumber = number;
  return e;
}

function matches(item, filter) {
  return Object.entries(filter).every(([key, want]) => {
    const have = item[key];
    if (want && typeof want === "object" && "_contains" in want)
      return String(have ?? "").toLowerCase().includes(String(want._contains).toLowerCase());
    if (want && typeof want === "object" && "_greaterThan" in want)
      return String(have ?? "") > String(want._greaterThan);
    return have === want;
  });
}

function elements(list, path) {
  const get = () => list.map((item, i) => (item && typeof item === "object" ? specifier(item, `${path}[${i}]`) : item));
  get.whose = (filter) => elements(list.filter((item) => matches(item, filter)), `${path}.whose`);
  return get;
}

function specifier(object, path) {
  const out = {};
  for (const [key, value] of Object.entries(object)) {
    if (Array.isArray(value)) {
      out[key] = elements(value, `${path}.${key}`);
      continue;
    }
    out[key] = (...args) => {
      if (value && typeof value === "object" && "$error" in value) throw aeError(value.$error);
      if (args.length > 0) {
        calls.push({ path: `${path}.${key}`, args });
        return undefined;
      }
      if (value && typeof value === "object") return specifier(value, `${path}.${key}`);
      return value;
    };
  }
  return out;
}

globalThis.Application = (id) => {
  const app = fixture.apps?.[id];
  if (!app) throw aeError(-2700);
  return specifier(app, id);
};

const run = new Function(`${source}\nreturn run;`)();
process.stdout.write(run([params]));
if (calls.length > 0) process.stderr.write(JSON.stringify(calls));
