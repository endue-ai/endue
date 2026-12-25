// What the seed takes when several worktrees give to it: only what loads beside what it has.

import assert from "node:assert/strict";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { test } from "node:test";
import { give, seedOf, withUsers } from "./warm-target.mjs";

const REGISTRY = "registry+https://github.com/rust-lang/crates.io-index#";
const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.UTC(2026, 11, 23);
const mac = { skip: process.platform !== "darwin" && "clones are for APFS" };
const seedHere = () => join(mkdtempSync(join(tmpdir(), "desk-seed-")), "1.99.0");

/** A registry crate's folder name and package, and what each worktree's build of it says. */
const unit = (name, hash) => ({ name, unit: `${name}-${hash}`, id: `${REGISTRY}${name}@1.0.0` });
const SYS = unit("sqlite-sys", "aaaaaaaaaaaaaaaa");
const SQL = unit("sqlite", "bbbbbbbbbbbbbbbb");
const LOG = unit("log", "cccccccccccccccc");
/** sqlite is built on sqlite-sys, whose script writes a file that it includes; log on neither. */
const USERS = (ids) =>
  withUsers(
    [
      { id: SQL.id, dependencies: [SYS.id] },
      { id: SYS.id, dependencies: [] },
      { id: LOG.id, dependencies: [] },
    ],
    ids,
  );

/** A build folder in which `crates`, `[crate, what its library holds]`, were made at `time`. */
function builtOf(crates, time = 1_700_000_000) {
  const debug = join(mkdtempSync(join(tmpdir(), "desk-warm-")), "target/debug");
  for (const [{ name, unit }, text] of crates)
    for (const path of [`.fingerprint/${unit}/lib-${name}`, `deps/lib${unit}.rmeta`]) {
      mkdirSync(dirname(join(debug, path)), { recursive: true });
      writeFileSync(join(debug, path), text);
      utimesSync(join(debug, path), time, time);
    }
  return { debug, units: () => new Map(crates.map(([{ unit, id }]) => [unit, id])), users: USERS };
}

const holds = (seed, { unit }) =>
  existsSync(join(seed, `debug/deps/lib${unit}.rmeta`))
    ? readFileSync(join(seed, `debug/deps/lib${unit}.rmeta`), "utf8")
    : undefined;

test("a crate built on another worktree's copy of what the seed has stays out of it", mac, () => {
  const seed = seedHere();
  const first = builtOf([[SYS, "in /work/one"]]);
  assert.equal(give({ seed, key: "tests", now: NOW, ...first }), 1);
  // The same names, and another folder in what the script wrote: rustc refuses to load the two together.
  const second = builtOf([
    [SYS, "in /work/two"],
    [SQL, "on /work/two"],
    [LOG, "log"],
  ]);
  assert.equal(give({ seed, key: "the shell", now: NOW, ...second }), 1);
  assert.equal(holds(seed, SYS), "in /work/one");
  assert.equal(holds(seed, SQL), undefined);
  assert.equal(holds(seed, LOG), "log");
  const { units: listed } = JSON.parse(readFileSync(join(seed, "list.json"), "utf8"));
  assert.deepEqual(Object.keys(listed).sort(), [LOG.unit, SYS.unit].sort(), "none it has not got");
});

test("what was left out comes from the next worktree that began with the seed", mac, () => {
  const seed = seedHere();
  const one = [SYS, "in /work/one"];
  give({ seed, key: "tests", now: NOW, ...builtOf([one]) });
  const two = builtOf([
    [SYS, "in /work/two"],
    [SQL, "on /work/two"],
  ]);
  assert.equal(give({ seed, key: "the shell", now: NOW, ...two }), 0);
  let asked = 0;
  const units = () => {
    asked += 1;
    return two.units();
  };
  assert.equal(give({ seed, key: "the shell", now: NOW + DAY / 2, ...two, units }), 0);
  assert.equal(asked, 0, "the folder that had nothing to give is asked once a day");
  const three = builtOf([one, [SQL, "on /work/one"]]);
  assert.equal(give({ seed, key: "the shell", now: NOW + DAY / 2, ...three }), 1);
  assert.equal(holds(seed, SQL), "on /work/one");
});

test("the same library made again at another time is the same", mac, () => {
  const seed = seedHere();
  give({ seed, key: "tests", now: NOW, ...builtOf([[SYS, "alike"]]) });
  const again = builtOf(
    [
      [SYS, "alike"],
      [SQL, "on it"],
    ],
    1_700_009_999,
  );
  assert.equal(give({ seed, key: "the shell", now: NOW, ...again }), 1);
  assert.equal(holds(seed, SQL), "on it");
});

test("a library of the same size and time with other bytes is another", mac, () => {
  const seed = seedHere();
  give({ seed, key: "tests", now: NOW, ...builtOf([[SYS, "in /work/one"]]) });
  // Two worktrees that began at once, whose names are as long as each other.
  const other = builtOf([
    [SYS, "in /work/two"],
    [SQL, "on /work/two"],
  ]);
  assert.equal(give({ seed, key: "the shell", now: NOW, ...other }), 0);
  assert.equal(holds(seed, SQL), undefined);
});

test("the seeds kept before each held one build's crates are read no more, and leave", mac, () => {
  const seeds = mkdtempSync(join(tmpdir(), "desk-seed-"));
  const seed = seedOf("rustc 1.99.0\nrelease: 1.99.0\n", { DESK_TARGET_SEED: seeds });
  const before = join(seeds, "1.99.0");
  assert.notEqual(seed, before);
  const build = builtOf([[LOG, "log"]]);
  give({ seed: before, key: "tests", now: NOW - 20 * DAY, ...build });
  give({ seed, key: "tests", now: NOW, ...build });
  assert.deepEqual(readdirSync(seeds), [basename(seed)]);
});
