// Runs one of the desk's JXA scripts (crates/desk-sys/src/scripting) in Node against fake apps, as
// osascript would run it on macOS: `run` gets the params as its one argument and what it returns
// is printed. JXA's `Application(id)` answers the app the fixture holds under that bundle id; each
// of its properties is called as JXA calls one (`tab.name()`), an object property is a specifier
// that can also be called (`mail.inbox.messages`, `window.currentTab().index()`), and arrays are
// elements (`window.tabs()`), which also answer one property of every element at once
// (`messages.subject()`), `byId`, `byName` and `whose`. `{ "$error": -1728 }` throws the Apple
// Event error with that number, `{ "$date": "…" }` is a Date. `whose` filters by
// `{ property: value }`, `{ property: { _contains | _greaterThan | _lessThan: value } }`, `_and`
// and `_or`. An app's `$classes` are the classes a script makes (`Mail.OutgoingMessage({...})`),
// each with its defaults.
//
// Every change a script makes is recorded under `calls`, printed to stderr as JSON: a command
// called with arguments, a property set (`message.readStatus = true`), an element pushed
// (`notes.push(note)`, with the made object's class and properties) and one the fixture marks
// `{ "$command": answer }` (`message.send()`). `Path("/a")` is `{ "$path": "/a" }`; `delay` waits
// for nothing.
//
// usage: node harness.mjs <script file> <fixture file> <params JSON>
import { readFileSync } from "node:fs";

const [sourcePath, fixturePath, params] = process.argv.slice(2);
const source = readFileSync(sourcePath, "utf8");
const fixture = JSON.parse(readFileSync(fixturePath, "utf8"));
const calls = [];
const MADE = Symbol("made");
let made = 0;

function aeError(number) {
  const e = new Error(`Apple Event error ${number}`);
  e.errorNumber = number;
  return e;
}

const isPlain = (v) =>
  v !== null &&
  typeof v === "object" &&
  !Array.isArray(v) &&
  !["$error", "$date", "$command", "$path"].some((key) => key in v);

/** What JXA answers for a fixture's value. */
function answer(value, path) {
  if (value && typeof value === "object" && "$error" in value) throw aeError(value.$error);
  if (value && typeof value === "object" && "$date" in value) return new Date(value.$date);
  if (value && typeof value === "object" && "$command" in value) {
    calls.push({ path });
    return value.$command;
  }
  if (Array.isArray(value)) return elements(value, path)();
  if (isPlain(value)) return specifier(value, path);
  return value;
}

/** A value as `whose` compares it: dates by time, errors as nothing. */
function plain(value) {
  if (value && typeof value === "object" && "$date" in value) return Date.parse(value.$date);
  if (value instanceof Date) return value.getTime();
  if (value && typeof value === "object" && "$error" in value) return undefined;
  return value;
}

function matches(item, filter) {
  return Object.entries(filter).every(([key, want]) => {
    if (key === "_and") return want.every((f) => matches(item, f));
    if (key === "_or") return want.some((f) => matches(item, f));
    const have = plain(item[key]);
    if (want && typeof want === "object" && !(want instanceof Date)) {
      if ("_contains" in want)
        return String(have ?? "")
          .toLowerCase()
          .includes(String(want._contains).toLowerCase());
      if ("_greaterThan" in want) return have > plain(want._greaterThan);
      if ("_lessThan" in want) return have < plain(want._lessThan);
    }
    return have === plain(want);
  });
}

/** A specifier for something that is not there: it chains, and every call throws -1728. */
function missing() {
  const fail = () => {
    throw aeError(-1728);
  };
  return new Proxy(fail, {
    get: (_, key) =>
      typeof key === "symbol" || key === "toJSON" || key === "then" ? undefined : missing(),
  });
}

function elements(list, path) {
  const one = (item, where) => (item ? specifier(item, where) : missing());
  return new Proxy(function elementsOf() {}, {
    apply: () => list.map((item, i) => (isPlain(item) ? specifier(item, `${path}[${i}]`) : item)),
    get: (_, key) => {
      if (typeof key === "symbol") return undefined;
      if (key === "whose")
        return (filter) =>
          elements(
            list.filter((item) => matches(item, filter)),
            `${path}.whose`,
          );
      if (key === "byId")
        return (id) =>
          one(
            list.find((item) => item.id === id),
            `${path}.byId`,
          );
      if (key === "byName")
        return (name) =>
          one(
            list.find((item) => item.name === name),
            `${path}.byName`,
          );
      if (key === "push")
        return (thing) => {
          const { kind, object } = thing[MADE];
          calls.push({ path: `${path}.push`, class: kind, properties: structuredClone(object) });
          list.push(object);
        };
      if (key === "length") return list.length;
      // One property of every element at once.
      return () => list.map((item, i) => answer(item[key], `${path}[${i}].${key}`));
    },
  });
}

function specifier(object, path) {
  return new Proxy(
    {},
    {
      get: (_, key) => {
        if (key === MADE) return object[MADE];
        if (typeof key === "symbol" || key === "toJSON" || key === "then") return undefined;
        const classes = object.$classes ?? {};
        if (key in classes)
          return (properties) => {
            made += 1;
            const thing = { id: `new-${made}`, ...structuredClone(classes[key]), ...properties };
            const spec = specifier(thing, `new ${key}`);
            Object.defineProperty(thing, MADE, { value: { kind: key, object: thing } });
            return spec;
          };
        if (!(key in object)) return missing();
        const value = object[key];
        const where = `${path}.${key}`;
        if (Array.isArray(value)) return elements(value, where);
        const call = (...args) => {
          if (args.length > 0) {
            calls.push({ path: where, args });
            return undefined;
          }
          return answer(value, where);
        };
        if (!isPlain(value)) return call;
        // An object property: called, or used as a specifier at once.
        return new Proxy(call, { get: (_, k) => specifier(value, where)[k] });
      },
      set: (_, key, value) => {
        calls.push({ path: `${path}.${String(key)}`, set: value });
        return true;
      },
    },
  );
}

globalThis.Application = (id) => {
  const app = fixture.apps?.[id];
  if (!app) throw aeError(-2700);
  return specifier(app, id);
};

globalThis.Path = (path) => ({ $path: path });
globalThis.delay = () => {};

const run = new Function(`${source}\nreturn run;`)();
process.stdout.write(run([params]));
process.stderr.write(JSON.stringify(calls));
