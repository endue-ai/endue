#!/usr/bin/env node
// warm-target: a new worktree's first build finds its dependencies compiled.
//
// About half of a build from nothing is crates from crates.io, the same in every worktree of this
// computer: cargo names what it makes of one by the crate, its features, the profile and the compiler,
// not by the folder. So a finished build leaves them in one place, the seed, and a worktree that has no
// target/debug begins with a clone of it. On APFS a clone takes neither time nor space until one side
// changes a file, so this is for macOS; elsewhere, and in CI, both commands do nothing.
// The name is not the whole of it: a crate that includes what its build script wrote holds that file's
// path, so two worktrees' copies differ under one name, and rustc loads what was built on the one with
// that one alone. So the seed takes nothing that was built on another copy than its own.
// Our own crates are never kept: a test program holds the path of the folder it was built in. Nor is a
// crate that depends on one of them, which cargo compiles again wherever ours is newer.
//
//   node scripts/warm-target.mjs take                 fill target/debug, if there is none
//   node scripts/warm-target.mjs give -- <cargo ...>  keep the dependencies `cargo <cargo ...>` uses

import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");

/** A dependency that no build has used for this long leaves the seed. */
const KEEP_DAYS = 14;
const DAY = 24 * 60 * 60 * 1000;

/** What a build's name ends with: the hash cargo gives a unit. */
const HASH = /-([0-9a-f]{16})(?=$|\.)/u;

/**
 * What a crate's build script downloads into its own folder: CEF, 135 MB. It is kept though the crate
 * itself is compiled again, for the script to find it there.
 */
const FETCHED = new Map([["cef-dll-sys", /^cef_macos_/u]]);

/**
 * The packages that are compiled again in every worktree, from `cargo metadata`: ours, and the ones that
 * depend on one of them. A registry crate does where Cargo.toml puts a crate of ours in another's place.
 */
export function remadeOf({ packages, resolve: { nodes } }) {
  return withUsers(
    nodes,
    packages.filter(({ source }) => source === null).map(({ id }) => id),
  );
}

/** The packages `ids` and all that depend on one of them, however far up, by cargo metadata's `nodes`. */
export function withUsers(nodes, ids) {
  const users = new Map();
  for (const { id, dependencies } of nodes)
    for (const used of dependencies) users.set(used, [...(users.get(used) ?? []), id]);
  const all = new Set(ids);
  // What is added meanwhile has its turn too.
  for (const id of all) for (const user of users.get(id) ?? []) all.add(user);
  return all;
}

/**
 * The units of crates from a registry that a build used, from cargo's `--message-format=json`: the
 * folder names under .fingerprint/ (`serde-0123456789abcdef`), each with the id of its package. None of
 * the packages in `remade`, but for the runs of build scripts that fetch something.
 */
export function unitsOf(messages, remade = new Set()) {
  const units = new Map();
  for (const line of messages.split("\n")) {
    if (!line.startsWith("{")) continue;
    const { reason, package_id: id = "", filenames = [], out_dir: out } = JSON.parse(line);
    // registry+https://github.com/rust-lang/crates.io-index#serde@1.0.228
    const name = /^registry\+.*#([\w-]+)@/u.exec(id)?.[1];
    if (!name) continue;
    if (reason === "build-script-executed" && (FETCHED.has(name) || !remade.has(id)))
      units.set(basename(dirname(out)), id);
    if (reason !== "compiler-artifact" || remade.has(id)) continue;
    for (const file of filenames) {
      // A build script's program is build/<unit>/build-script-build, the rest deps/lib<crate>-<hash>.rlib.
      const folder = basename(dirname(file));
      const hash = HASH.exec(folder)?.[1] ?? HASH.exec(basename(file))?.[1];
      if (hash) units.set(`${name}-${hash}`, id);
    }
  }
  return units;
}

const namesIn = (folder) => (existsSync(folder) ? readdirSync(folder) : []);

/** The files and folders of each of `units` in the build folder `debug`, its record last. */
export function partsOf(units, debug) {
  const byHash = new Map();
  for (const file of namesIn(join(debug, "deps"))) {
    // The objects a crate was made of are in its library.
    const hash = file.endsWith(".o") ? undefined : HASH.exec(file)?.[1];
    if (hash) byHash.set(hash, [...(byHash.get(hash) ?? []), join("deps", file)]);
  }
  const parts = [];
  for (const unit of units) {
    const built = join("build", unit);
    const fetched = FETCHED.get(unit.replace(HASH, ""));
    if (fetched) {
      const out = join(built, "out");
      const names = namesIn(join(debug, out)).filter((name) => fetched.test(name));
      if (names.length > 0) parts.push({ unit, paths: names.map((name) => join(out, name)) });
      continue;
    }
    const record = join(".fingerprint", unit);
    if (!existsSync(join(debug, record))) continue;
    parts.push({
      unit,
      paths: [
        ...(byHash.get(HASH.exec(unit)?.[1]) ?? []),
        ...(existsSync(join(debug, built)) ? [built] : []),
        record,
      ],
    });
  }
  return parts;
}

/** The seed's list: `units` with the time each was last used, `given` the builds it has been given. */
function readList(seed) {
  try {
    return JSON.parse(readFileSync(join(seed, "list.json"), "utf8"));
  } catch {
    return { units: {}, given: {} };
  }
}

/** Clone `paths` of `from` into the folders they have there under `to`, keeping their times. */
function clone(from, to, paths) {
  const byFolder = new Map();
  for (const path of paths)
    byFolder.set(dirname(path), [...(byFolder.get(dirname(path)) ?? []), path]);
  for (const [folder, all] of byFolder) {
    mkdirSync(join(to, folder), { recursive: true });
    for (let at = 0; at < all.length; at += 500) {
      const some = all.slice(at, at + 500).map((path) => join(from, path));
      const { status, stderr } = spawnSync("cp", ["-cpR", ...some, join(to, folder)]);
      if (status !== 0) throw new Error(`cp: ${stderr}`);
    }
  }
}

/** The attributes that keep a folder out of Time Machine's backups and iCloud Drive's copies. */
const MARKS = /^com\.apple\.(?:metadata:com_apple_backup_excludeItem|fileprovider\.ignore)/u;

/**
 * Make the folder `to`, if it is not there, marked as cargo marked `from` when it made that one: a
 * cache, with nothing in it to back up.
 */
function folderLike(from, to) {
  if (existsSync(to)) return;
  mkdirSync(to, { recursive: true });
  const xattr = (...args) => spawnSync("xattr", args, { encoding: "utf8" }).stdout ?? "";
  for (const name of xattr(from)
    .split("\n")
    .filter((name) => MARKS.test(name)))
    xattr("-wx", name, xattr("-px", name, from).replaceAll(/\s/gu, ""), to);
  const tag = join(from, "CACHEDIR.TAG");
  if (existsSync(tag)) copyFileSync(tag, join(to, "CACHEDIR.TAG"));
}

/** Run `work` while no other process does with this seed; nothing when one does. */
function alone(seed, now, work) {
  const lock = join(seed, "lock");
  try {
    mkdirSync(lock);
  } catch {
    // One that was killed left its lock.
    if (now - statSync(lock).mtimeMs < 10 * 60 * 1000) return undefined;
  }
  try {
    return work();
  } finally {
    rmSync(lock, { recursive: true, force: true });
  }
}

/** Whether both build folders hold the same library of a unit, whenever each was made. */
function alike(one, other, { paths }) {
  const libraries = paths.filter((path) => /\.(?:rmeta|dylib)$/u.test(path));
  return libraries.every((path) => {
    const [here, there] = [join(one, path), join(other, path)];
    if (!existsSync(there) || statSync(here).size !== statSync(there).size) return false;
    return readFileSync(here).equals(readFileSync(there));
  });
}

/**
 * Add the dependencies of a finished build to the seed, but for those built on another copy of a crate
 * than the one the seed has.
 * @param {{ seed: string, debug: string, key: string, units: () => Map<string, string>,
 *   users?: (ids: Set<string>) => Set<string>, now?: number }} build
 *   `key` names the build, `units` answers what of it is for every worktree and of which package, `users`
 *   the packages it is given and all that depend on them
 * @returns {number} how many units were new
 */
export function give({ seed, debug, key, units, users = (ids) => ids, now = Date.now() }) {
  // A folder that had something left out is asked again tomorrow, and the next worktree at once.
  const here = `${key} ${debug}`;
  const { given } = readList(seed);
  if ([key, here].some((name) => now - (given[name] ?? 0) < DAY)) return 0;
  const packages = units();
  const used = partsOf(packages.keys(), debug);
  folderLike(dirname(debug), seed);
  const added = alone(seed, now, () => {
    const list = readList(seed);
    const ids = (parts) => new Set(parts.map(({ unit }) => packages.get(unit)));
    const kept = used.filter(({ unit }) => unit in list.units);
    const apart = users(ids(kept.filter((part) => !alike(debug, join(seed, "debug"), part))));
    const fresh = used.filter(
      ({ unit }) => !(unit in list.units) && !apart.has(packages.get(unit)),
    );
    // Records last: a unit without one is not there yet.
    const paths = fresh.flatMap((part) => part.paths);
    const isRecord = (path) => path.startsWith(".fingerprint");
    clone(
      debug,
      join(seed, "debug"),
      paths.filter((path) => !isRecord(path)),
    );
    clone(debug, join(seed, "debug"), paths.filter(isRecord));
    for (const { unit } of [...kept, ...fresh]) list.units[unit] = now;
    list.given[kept.length + fresh.length < used.length ? here : key] = now;
    forget(seed, list, now);
    writeFileSync(join(seed, "list.json"), `${JSON.stringify(list, null, 1)}\n`);
    forgetReleases(seed, now);
    return fresh.length;
  });
  return added ?? 0;
}

/** Take what no build has used for a while out of the seed and its list. */
function forget(seed, list, now) {
  const old = (time) => now - time > KEEP_DAYS * DAY;
  const units = Object.keys(list.units).filter((unit) => old(list.units[unit]));
  for (const { unit, paths } of partsOf(units, join(seed, "debug"))) {
    // The record first, for a clone that is under way.
    for (const path of paths.reverse())
      rmSync(join(seed, "debug", path), { recursive: true, force: true });
    delete list.units[unit];
  }
  for (const key of Object.keys(list.given)) if (old(list.given[key])) delete list.given[key];
}

/** Take the seed of another Rust release away whole once no build has added to it for as long. */
function forgetReleases(seed, now) {
  const all = dirname(seed);
  for (const name of readdirSync(all)) {
    if (name === basename(seed) || !/^\d+\.\d+\.\d+/u.test(name)) continue;
    // Only what has this script's list: the folder may be one that somebody named.
    const last = Math.max(0, ...Object.values(readList(join(all, name)).given ?? {}));
    if (last > 0 && now - last > KEEP_DAYS * DAY)
      rmSync(join(all, name), { recursive: true, force: true });
  }
}

/**
 * Clone the seed into a worktree that has not built yet.
 * @returns {number} how many units it begins with
 */
export function take({ seed, target }) {
  const debug = join(target, "debug");
  const from = join(seed, "debug");
  if (existsSync(debug) || !existsSync(join(from, ".fingerprint"))) return 0;
  folderLike(seed, target);
  const part = join(target, `.warm-${process.pid}`);
  try {
    const { status, stderr } = spawnSync("cp", ["-cpR", from, part]);
    if (status !== 0) throw new Error(`cp: ${stderr}`);
    // Whole at once. It fails where a build that started meanwhile has begun its own.
    renameSync(part, debug);
  } finally {
    rmSync(part, { recursive: true, force: true });
  }
  return readdirSync(join(debug, ".fingerprint")).length;
}

/** What decides the dependencies' files: the compiler, the versions, the profiles, and the command. */
function keyOf(args, compiler) {
  const manifest = readFileSync(join(root, "Cargo.toml"), "utf8");
  const profiles = manifest.split(/^(?=\[)/mu).filter((table) => /^\[profile\b/u.test(table));
  const lock = readFileSync(join(root, "Cargo.lock"), "utf8");
  const said = [compiler, lock, ...profiles, args.join(" ")].join("\0");
  return createHash("sha256").update(said).digest("hex").slice(0, 16);
}

/** `rustc -vV` of this checkout's toolchain, or "" without one. */
const compilerHere = () =>
  spawnSync("rustc", ["-vV"], { cwd: root, encoding: "utf8" }).stdout ?? "";

/**
 * Where the seed of a compiler is; DESK_TARGET_SEED overrides the folder. The one named by the release
 * alone held crates of several worktrees that do not load together: it is left to go with its age.
 */
export function seedOf(compiler, env = process.env) {
  const release = /^release: (.+)$/mu.exec(compiler)?.[1] ?? "none";
  return join(env.DESK_TARGET_SEED ?? join(homedir(), ".cache/desk/target-seed"), `${release}-2`);
}

/** Whether this computer keeps a seed: a Mac, outside CI, where nobody turned it off. */
export const keepsSeed = (platform = process.platform, env = process.env) =>
  platform === "darwin" && !env.CI && env.DESK_TARGET_SEED !== "";

/** What cargo answers to `args`, from what this computer has. */
function cargo(...args) {
  const { status, stdout } = spawnSync("cargo", [...args, "--offline"], {
    cwd: root,
    encoding: "utf8",
    maxBuffer: 1024 ** 3,
    stdio: ["ignore", "pipe", "ignore"],
  });
  if (status !== 0) throw new Error(`cargo ${args[0]} failed`);
  return stdout;
}

/** After `cargo <args>` built something: keep its dependencies. Never fails the build it follows. */
export function giveBuild(args) {
  if (!keepsSeed()) return;
  try {
    const compiler = compilerHere();
    let graph;
    const added = give({
      seed: seedOf(compiler),
      debug: join(process.env.CARGO_TARGET_DIR ?? join(root, "target"), "debug"),
      key: keyOf(args, compiler),
      units() {
        const host = /^host: (.+)$/mu.exec(compiler)?.[1] ?? "";
        const said = ["--format-version=1", "--all-features", "--filter-platform", host];
        graph = JSON.parse(cargo("metadata", ...said));
        return unitsOf(cargo(...args, "--message-format=json"), remadeOf(graph));
      },
      users: (ids) => withUsers(graph.resolve.nodes, ids),
    });
    if (added > 0) console.error(`warm-target: kept ${added} dependencies for the next worktree`);
  } catch (error) {
    console.error(`warm-target: kept nothing (${error.message})`);
  }
}

/** Before a build: begin with the seed. Never fails the build that follows. */
function takeSeed() {
  const target = process.env.CARGO_TARGET_DIR ?? join(root, "target");
  // Asking for the compiler takes longer than the rest when there is nothing to do.
  if (!keepsSeed() || existsSync(join(target, "debug"))) return;
  try {
    const units = take({ seed: seedOf(compilerHere()), target });
    if (units > 0) console.error(`warm-target: ${units} dependencies are compiled already`);
  } catch (error) {
    console.error(`warm-target: this build begins from nothing (${error.message})`);
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [command, , ...args] = process.argv.slice(2);
  if (command === "give") giveBuild(args);
  else if (command === "take") takeSeed();
}
