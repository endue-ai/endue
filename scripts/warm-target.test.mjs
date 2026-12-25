import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  statSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { give, keepsSeed, partsOf, remadeOf, seedOf, take, unitsOf } from "./warm-target.mjs";

const SERDE = "1111111111111111";
const SCRIPT = "2222222222222222";
const RUN = "3333333333333333";
const OURS = "4444444444444444";
const REGISTRY = "registry+https://github.com/rust-lang/crates.io-index#";
const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.UTC(2026, 11, 23);

/** A worktree's target/ after a build of serde (with a build script) and a crate of ours. */
function built() {
  const target = join(mkdtempSync(join(tmpdir(), "desk-warm-")), "target");
  const debug = join(target, "debug");
  const files = {
    [`.fingerprint/serde-${SERDE}/lib-serde`]: "record",
    [`.fingerprint/serde-${SCRIPT}/build-script-build-script-build`]: "record",
    [`.fingerprint/serde-${RUN}/run-build-script-build-script-build`]: "record",
    [`.fingerprint/desk-core-${OURS}/lib-desk_core`]: "record",
    [`deps/libserde-${SERDE}.rlib`]: "serde",
    [`deps/libserde-${SERDE}.rmeta`]: "serde",
    [`deps/serde-${SERDE}.d`]: "serde",
    [`deps/serde-${SERDE}.serde.0a1b-cgu.0.rcgu.o`]: "an object",
    [`deps/libdesk_core-${OURS}.rlib`]: "ours",
    [`build/serde-${SCRIPT}/build-script-build`]: "a program",
    [`build/serde-${RUN}/output`]: "cargo:rustc-cfg=x",
    [`build/serde-${RUN}/out/made.rs`]: "made",
  };
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(debug, path)), { recursive: true });
    writeFileSync(join(debug, path), text);
    utimesSync(join(debug, path), 1_700_000_000, 1_700_000_000);
  }
  return { target, debug };
}

/** What cargo says of that build. */
function said(debug) {
  const serde = `${REGISTRY}serde@1.0.228`;
  const ours = "path+file:///work/crates/desk-core#0.0.0";
  const messages = [
    {
      reason: "compiler-artifact",
      package_id: serde,
      filenames: [join(debug, `build/serde-${SCRIPT}/build-script-build`)],
    },
    {
      reason: "build-script-executed",
      package_id: serde,
      out_dir: join(debug, `build/serde-${RUN}/out`),
    },
    {
      reason: "compiler-artifact",
      package_id: serde,
      filenames: ["rlib", "rmeta"].map((kind) => join(debug, `deps/libserde-${SERDE}.${kind}`)),
    },
    {
      reason: "compiler-artifact",
      package_id: ours,
      filenames: [join(debug, `deps/libdesk_core-${OURS}.rlib`)],
    },
    { reason: "build-finished", success: true },
  ];
  return messages.map((message) => JSON.stringify(message)).join("\n");
}

const seedHere = () => join(mkdtempSync(join(tmpdir(), "desk-seed-")), "1.99.0");
const units = (debug) => readdirSync(join(debug, ".fingerprint")).sort();
const mac = { skip: process.platform !== "darwin" && "clones are for APFS" };

test("the units of a build are those of crates from a registry, build scripts and their runs too", () => {
  const { debug } = built();
  assert.deepEqual(
    [...unitsOf(said(debug)).keys()].sort(),
    [`serde-${SERDE}`, `serde-${SCRIPT}`, `serde-${RUN}`].sort(),
  );
  assert.deepEqual([...unitsOf("").keys()], []);
});

test("what depends on a crate of ours is compiled again everywhere, however far down it is", () => {
  const crate = (name, ...on) => ({
    id: `${REGISTRY}${name}@1.0.0`,
    dependencies: on.map(({ id }) => id),
  });
  const ours = (name, ...on) => ({ ...crate(name, ...on), id: `path+file:///work/${name}#0.0.0` });
  const serde = crate("serde");
  // Ours in the place of a registry's, as Cargo.toml patches it.
  const bzip2 = ours("bzip2", serde);
  const download = crate("download-cef", bzip2, serde);
  const engine = crate("cef-dll-sys", download);
  const desk = ours("desk-shell", engine, serde);
  const nodes = [desk, engine, download, bzip2, serde];
  const packages = nodes.map(({ id }) => ({
    id,
    source: id.startsWith("path+") ? null : "registry+https://github.com/rust-lang/crates.io-index",
  }));
  assert.deepEqual(
    [...remadeOf({ packages, resolve: { nodes } })].sort(),
    [bzip2, desk, download, engine].map(({ id }) => id).sort(),
  );
});

/** A build of the shell: a script that downloads CEF, builds with it, and its crate. */
function fetchedIn(debug) {
  const files = {
    [`.fingerprint/cef-dll-sys-${RUN}/run-build-script-build-script-build`]: "record",
    [`.fingerprint/cef-dll-sys-${SERDE}/lib-cef_dll_sys`]: "record",
    [`build/cef-dll-sys-${RUN}/output`]: "cargo::metadata=CEF_DIR=here",
    [`build/cef-dll-sys-${RUN}/out/cef_macos_aarch64/archive.json`]: "{}",
    [`build/cef-dll-sys-${RUN}/out/cef_binary_156_macosarm64_minimal.tar.bz2`]: "packed",
    // CMake refuses this file in any other folder than the one it was made in.
    [`build/cef-dll-sys-${RUN}/out/build/CMakeCache.txt`]: "CMAKE_CACHEFILE_DIR",
  };
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(debug, path)), { recursive: true });
    writeFileSync(join(debug, path), text);
  }
  const id = `${REGISTRY}cef-dll-sys@156.4.0+156.0.26`;
  const messages = [
    {
      reason: "build-script-executed",
      package_id: id,
      out_dir: join(debug, `build/cef-dll-sys-${RUN}/out`),
    },
    {
      reason: "compiler-artifact",
      package_id: id,
      filenames: [join(debug, `deps/libcef_dll_sys-${SERDE}.rlib`)],
    },
  ];
  return unitsOf(messages.map((message) => JSON.stringify(message)).join("\n"), new Set([id]));
}

test("of a crate that is compiled again only what its build script fetched goes along", mac, () => {
  const { debug } = built();
  const fetched = fetchedIn(debug);
  assert.deepEqual([...fetched.keys()], [`cef-dll-sys-${RUN}`]);
  const seed = seedHere();
  assert.equal(give({ seed, debug, key: "the shell", units: () => fetched, now: NOW }), 1);
  give({ seed, debug, key: "tests", units: () => unitsOf(said(debug)), now: NOW });
  const target = join(mkdtempSync(join(tmpdir(), "desk-warm-")), "target");
  take({ seed, target });
  const warm = join(target, "debug");
  assert.deepEqual(units(warm), [`serde-${SERDE}`, `serde-${SCRIPT}`, `serde-${RUN}`].sort());
  const engine = join(warm, `build/cef-dll-sys-${RUN}`);
  assert.deepEqual(readdirSync(engine), ["out"]);
  assert.deepEqual(readdirSync(join(engine, "out")), ["cef_macos_aarch64"]);
  give({ seed, debug, key: "later", units: () => new Map(), now: NOW + 28 * DAY });
  assert.equal(
    existsSync(join(seed, `debug/build/cef-dll-sys-${RUN}/out/cef_macos_aarch64`)),
    false,
  );
});

test("a unit's parts end with its record, and leave out the objects its library holds", () => {
  const { debug } = built();
  const [{ paths }] = partsOf([`serde-${SERDE}`], debug);
  assert.deepEqual(paths.slice(0, -1).sort(), [
    `deps/libserde-${SERDE}.rlib`,
    `deps/libserde-${SERDE}.rmeta`,
    `deps/serde-${SERDE}.d`,
  ]);
  assert.equal(paths.at(-1), `.fingerprint/serde-${SERDE}`);
  assert.deepEqual(partsOf(["serde-5555555555555555"], debug), [], "one that is not there");
});

test(
  "a new worktree begins with the dependencies, at their own times, and none of our crates",
  mac,
  () => {
    const { debug } = built();
    const seed = seedHere();
    assert.equal(
      give({ seed, debug, key: "tests", units: () => unitsOf(said(debug)), now: NOW }),
      3,
    );
    const target = join(mkdtempSync(join(tmpdir(), "desk-warm-")), "target");
    assert.equal(take({ seed, target }), 3);
    const warm = join(target, "debug");
    assert.deepEqual(units(warm), [`serde-${SERDE}`, `serde-${SCRIPT}`, `serde-${RUN}`].sort());
    assert.equal(readFileSync(join(warm, `deps/libserde-${SERDE}.rlib`), "utf8"), "serde");
    assert.equal(readFileSync(join(warm, `build/serde-${RUN}/out/made.rs`), "utf8"), "made");
    assert.equal(existsSync(join(warm, `deps/libdesk_core-${OURS}.rlib`)), false);
    // Cargo compares times: one that moved would have it compile again.
    assert.equal(statSync(join(warm, `deps/libserde-${SERDE}.rlib`)).mtimeMs, 1_700_000_000_000);
    assert.deepEqual(readdirSync(target), ["debug"], "nothing else is left behind");
  },
);

test(
  "the folders it makes are marked as cargo marks its own: no backup of them, a cache",
  mac,
  () => {
    const { target: from, debug } = built();
    const mark = "com.apple.metadata:com_apple_backup_excludeItem";
    execFileSync("xattr", ["-w", mark, "com.apple.backupd", from]);
    execFileSync("xattr", ["-w", "com.example.else", "1", from]);
    writeFileSync(join(from, "CACHEDIR.TAG"), "Signature");
    const seed = seedHere();
    give({ seed, debug, key: "tests", units: () => unitsOf(said(debug)), now: NOW });
    const target = join(mkdtempSync(join(tmpdir(), "desk-warm-")), "target");
    take({ seed, target });
    for (const folder of [seed, target]) {
      const names = execFileSync("xattr", [folder], { encoding: "utf8" });
      assert.ok(names.includes(mark), folder);
      assert.ok(!names.includes("com.example.else"), folder);
      assert.equal(readFileSync(join(folder, "CACHEDIR.TAG"), "utf8"), "Signature");
    }
  },
);

test("a worktree that has built keeps its own, and an empty seed gives nothing", mac, () => {
  const { debug } = built();
  const seed = seedHere();
  const target = join(mkdtempSync(join(tmpdir(), "desk-warm-")), "target");
  assert.equal(take({ seed, target }), 0);
  assert.equal(existsSync(target), false);
  give({ seed, debug, key: "tests", units: () => unitsOf(said(debug)), now: NOW });
  mkdirSync(join(target, "debug"), { recursive: true });
  assert.equal(take({ seed, target }), 0);
  assert.deepEqual(readdirSync(join(target, "debug")), []);
});

test(
  "a build goes on from nothing where the seed cannot be read, and leaves nothing half done",
  mac,
  () => {
    const { debug } = built();
    const seeds = mkdtempSync(join(tmpdir(), "desk-seed-"));
    const compiler = spawnSync("rustc", ["-vV"], { encoding: "utf8" }).stdout ?? "";
    const seed = seedOf(compiler, { DESK_TARGET_SEED: seeds });
    give({ seed, debug, key: "tests", units: () => unitsOf(said(debug)), now: NOW });
    const target = join(mkdtempSync(join(tmpdir(), "desk-warm-")), "target");
    const script = fileURLToPath(new URL("warm-target.mjs", import.meta.url));
    const env = { ...process.env, CI: "", DESK_TARGET_SEED: seeds, CARGO_TARGET_DIR: target };
    const run = () => spawnSync(process.execPath, [script, "take"], { encoding: "utf8", env });
    chmodSync(join(seed, "debug/deps"), 0o000);
    const failed = run();
    chmodSync(join(seed, "debug/deps"), 0o755);
    assert.equal(failed.status, 0);
    assert.match(failed.stderr, /begins from nothing/);
    assert.deepEqual(readdirSync(target), []);
    const whole = run();
    assert.equal(whole.status, 0);
    assert.match(whole.stderr, /3 dependencies are compiled already/);
  },
);

test("the same build is asked about once a day, another one at once", mac, () => {
  const { debug } = built();
  const seed = seedHere();
  let asked = 0;
  const build = (key, now) =>
    give({
      seed,
      debug,
      key,
      now,
      units() {
        asked += 1;
        return unitsOf(said(debug));
      },
    });
  assert.equal(build("tests", NOW), 3);
  assert.equal(build("tests", NOW + DAY / 2), 0);
  assert.equal(asked, 1);
  assert.equal(build("the shell", NOW), 0, "nothing new in it");
  assert.equal(build("tests", NOW + 2 * DAY), 0);
  assert.equal(asked, 3);
});

test("a dependency no build has used for two weeks leaves the seed", mac, () => {
  const { debug } = built();
  const seed = seedHere();
  give({ seed, debug, key: "tests", units: () => unitsOf(said(debug)), now: NOW });
  give({ seed, debug, key: "tests", units: () => unitsOf(said(debug)), now: NOW + 13 * DAY });
  assert.equal(units(join(seed, "debug")).length, 3, "used again meanwhile");
  give({ seed, debug, key: "later", units: () => new Map(), now: NOW + 28 * DAY });
  assert.deepEqual(units(join(seed, "debug")), []);
  assert.deepEqual(readdirSync(join(seed, "debug/deps")), []);
  const { units: listed, given } = JSON.parse(readFileSync(join(seed, "list.json"), "utf8"));
  assert.deepEqual(listed, {});
  assert.deepEqual(Object.keys(given), ["later"]);
});

test(
  "the seed of a Rust release nobody builds with leaves too, and nothing that is not a seed",
  mac,
  () => {
    const { debug } = built();
    const seed = seedHere();
    const folder = dirname(seed);
    const build = (release, now) =>
      give({
        seed: join(folder, release),
        debug,
        key: "tests",
        units: () => unitsOf(said(debug)),
        now,
      });
    build("1.97.0", NOW - 20 * DAY);
    build("1.98.0", NOW - 10 * DAY);
    // What somebody else keeps there: another name, and a release's name without a list of ours.
    for (const other of ["notes", "1.2.3"]) mkdirSync(join(folder, other));
    writeFileSync(join(folder, "notes/list.json"), '{"units":{},"given":{"tests":1}}');
    writeFileSync(join(folder, "1.2.3/list.json"), "[]");
    build("1.99.0", NOW);
    assert.deepEqual(readdirSync(folder).sort(), ["1.2.3", "1.98.0", "1.99.0", "notes"]);
  },
);

test(
  "while another build gives, this one leaves the seed alone; a lock left behind is passed",
  mac,
  () => {
    const { debug } = built();
    const seed = seedHere();
    const lock = join(seed, "lock");
    mkdirSync(lock, { recursive: true });
    const now = Date.now();
    const build = () => give({ seed, debug, key: "tests", units: () => unitsOf(said(debug)), now });
    assert.equal(build(), 0);
    assert.equal(existsSync(join(seed, "debug")), false);
    utimesSync(lock, now / 1000 - 3600, now / 1000 - 3600);
    assert.equal(build(), 3);
    assert.equal(existsSync(lock), false);
  },
);

test("it is for a Mac outside CI, unless it is turned off", () => {
  assert.equal(keepsSeed("darwin", {}), true);
  assert.equal(keepsSeed("darwin", { CI: "true" }), false);
  assert.equal(keepsSeed("darwin", { DESK_TARGET_SEED: "" }), false);
  assert.equal(keepsSeed("linux", {}), false);
  assert.equal(keepsSeed("win32", {}), false);
});
