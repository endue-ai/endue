import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { CANDIDATES, releaseProfile, rowOf, tableOf } from "./release-profile.mjs";

const repository = resolve(import.meta.dirname, "..");
const root = "/desk";
const folder = join(root, "target/release-profile");
const kept = join(folder, "results.json");
const measured = {
  date: "2026-12-08",
  load: { build: 1.234, bench: 0.9 },
  shellSeconds: 412.4,
  cliSeconds: 61,
  shellBytes: 61_240_000,
  cliBytes: 18_960_000,
  compose: [
    { frameMs: 0.52, cpuMs: 0.21, startMs: 27 },
    { frameMs: 0.9, cpuMs: 0.2, startMs: 26.2 },
    { frameMs: 0.5, cpuMs: 0.4, startMs: 40 },
  ],
  dragMs: [0.31, 0.25, 0.29],
};
const row = (results, name) =>
  tableOf(results, "a machine")
    .split("\n")
    .find((line) => line.startsWith(`| ${name} |`));

/** A machine on which each step answers at once. `fails` says which command does not. */
function machine({ files = {}, env = { CEF_PATH: "/cef" }, fails = () => false } = {}) {
  const calls = [];
  const removed = [];
  const shown = [];
  let clock = 0;
  return {
    calls,
    removed,
    shown,
    files,
    root,
    env,
    machine: "a machine",
    exists: (path) => path.startsWith(join("/cef/")),
    read: (path) => files[path],
    write: (path, text) => {
      files[path] = text;
    },
    remove(path) {
      removed.push(path);
      delete files[path];
    },
    size: (path) => (path.endsWith("endue-desk") ? 60_000_000 : 20_000_000),
    now: () => new Date(Date.UTC(2026, 11, 8) + 1000 * clock++),
    load: () => 1,
    rest: async () => {},
    say: (line) => shown.push(line),
    print: (text) => shown.push(text),
    run(command, args, env) {
      const line = [command, ...args].join(" ");
      calls.push({ line, env });
      if (fails(line, env)) return { status: 1, stdout: "", stderr: "" };
      if (command === "bash") return { status: 0, stdout: '{"DESK_PACKAGED_SHELL":"1"}' };
      if (line.includes("--bench compose") && !line.includes("--no-run")) {
        files[join(env.DESK_PERF_OUT, "compose.measured.json")] = JSON.stringify({
          compose: { p95Ms: 0.5, composeCpuP95Ms: 0.2 },
          composeStartup: { firstComposeMs: 27 },
        });
      }
      if (command === "pnpm" && line.includes("startup.perf.ts")) {
        files[join(root, "e2e/test-results/perf/startup.measured.json")] = JSON.stringify({
          startup: { readyMs: 900.4, firstFrameMs: 950.6 },
        });
      }
      const step = 'test a_drag_step ... drag-step-cost {"p50Ms":0.1,"p95Ms":0.3}\nok\n';
      return { status: 0, stdout: line.includes("a_drag_step") ? step : "" };
    },
  };
}
const results = ({ files }) => JSON.parse(files[kept]);

test("the candidates are Cargo's defaults, thin and full LTO, with and without symbols", () => {
  assert.deepEqual(
    Object.entries(CANDIDATES).map(([name, env]) => [
      name,
      env.CARGO_PROFILE_RELEASE_LTO,
      env.CARGO_PROFILE_RELEASE_CODEGEN_UNITS,
      env.CARGO_PROFILE_RELEASE_STRIP,
    ]),
    [
      ["defaults", "false", "16", "debuginfo"],
      ["defaults-stripped", "false", "16", "symbols"],
      ["thin", "thin", "16", "debuginfo"],
      ["thin-stripped", "thin", "16", "symbols"],
      ["fat", "fat", "1", "debuginfo"],
      ["fat-stripped", "fat", "1", "symbols"],
    ],
  );
});

test("a candidate's row is made from its measurements, the medians of the three runs", () => {
  assert.equal(
    rowOf("thin", measured),
    "| thin | 61.2 | 19.0 | 473 | 0.520 | 0.210 | 27.0 | 0.290 | - | 1.2, 0.9 |",
  );
  const startup = { load: 1.06, readyMs: 1839.5, firstFrameMs: 1856 };
  assert.equal(
    rowOf("fat", { ...measured, startup }),
    "| fat | 61.2 | 19.0 | 473 | 0.520 | 0.210 | 27.0 | 0.290 | 1840, 1856 | 1.2, 0.9, 1.1 |",
  );
});

test("a run that failed is named, and so is a candidate with no run", () => {
  const some = { thin: { date: "2026-12-08", failed: "the shell's build" }, fat: measured };
  assert.equal(row(some, "thin"), "| thin | failed: the shell's build |");
  assert.equal(row(some, "defaults"), "| defaults | not measured |");
  assert.equal(row(some, "fat"), rowOf("fat", measured));
  const late = { thin: { ...measured, startup: { failed: "the start-up spec" } } };
  assert.equal(
    row(late, "thin"),
    rowOf("thin", measured).replace("| - |", "| failed: the start-up spec |"),
  );
});

test("the table names the machine and the day, and has all six", () => {
  const lines = tableOf({ fat: measured }, "a machine").split("\n");
  assert.equal(lines[0], "a machine, 2026-12-08.");
  assert.deepEqual(
    lines.filter((line) => /^\| [a-z]/.test(line)).map((line) => line.split(" ")[1]),
    Object.keys(CANDIDATES),
  );
});

test("a candidate is built as the package is, in a target folder that goes once it is measured", async () => {
  const host = machine();
  assert.equal(await releaseProfile(["--only", "thin-stripped"], host), 0);
  const target = join(folder, "thin-stripped");
  const cargo = host.calls.filter(({ line }) => line.startsWith("cargo "));
  assert.deepEqual(
    cargo.slice(0, 2).map(({ line }) => line),
    [
      "cargo build -q --bins --release -p desk-shell",
      "cargo build -q --bins --release -p desk-cli",
    ],
  );
  for (const { env } of cargo) {
    assert.equal(env.CARGO_TARGET_DIR, target);
    assert.equal(env.DESK_PACKAGED_SHELL, "1");
    for (const [name, value] of Object.entries(CANDIDATES["thin-stripped"])) {
      assert.equal(env[name], value);
    }
  }
  // Before its build, which is a clean one, and after its last measurement.
  assert.deepEqual(host.removed, [target, target]);
  const { compose, dragMs, shellBytes, cliBytes } = results(host)["thin-stripped"];
  assert.deepEqual(compose, Array(3).fill({ frameMs: 0.5, cpuMs: 0.2, startMs: 27 }));
  assert.deepEqual([dragMs, shellBytes, cliBytes], [[0.3, 0.3, 0.3], 60_000_000, 20_000_000]);
  assert.ok(
    !host.calls.some(({ line }) => line.includes("wdio")),
    "no start-up unless it is asked",
  );
});

test("a run goes on with the candidates that are left, and takes a failed one again", async () => {
  const before = Object.fromEntries(Object.keys(CANDIDATES).map((name) => [name, measured]));
  before.thin = { failed: "the shell's build" };
  delete before.fat;
  const files = { [kept]: JSON.stringify(before) };
  const host = machine({
    files,
    fails: (line, env) => env?.CARGO_PROFILE_RELEASE_LTO === "fat" && line.includes("--bench"),
  });
  assert.equal(await releaseProfile([], host), 1);
  const targets = new Set(host.calls.map(({ env }) => env?.CARGO_TARGET_DIR).filter(Boolean));
  assert.deepEqual([...targets], [join(folder, "thin"), join(folder, "fat")]);
  const after = results(host);
  assert.equal(after.thin.failed, undefined);
  assert.equal(after.fat.failed, "the compose bench's build");
  assert.deepEqual(after.defaults, measured);
  assert.equal(host.removed.at(-1), join(folder, "fat"), "a failed one's folder goes too");
  assert.match(host.shown.at(-1), /^\| fat \|.*failed: the compose bench's build/m);
});

test("the start-up spec runs for the candidates named alone, on a bundle of theirs", async () => {
  const before = Object.fromEntries(Object.keys(CANDIDATES).map((name) => [name, measured]));
  const host = machine({ files: { [kept]: JSON.stringify(before) } });
  assert.equal(await releaseProfile(["--startup", "thin,fat"], host), 0);
  const specs = host.calls.filter(({ line }) => line.includes("wdio"));
  assert.deepEqual(
    specs.map(({ env }) => env.DESK_APP),
    ["thin", "fat"].map((name) => join(folder, name, "bundle/endue.app/Contents/MacOS/endue-desk")),
  );
  const [build] = host.calls.filter(({ line }) => line.startsWith("cargo build"));
  for (const crate of ["desk-shell", "desk-boot"]) {
    assert.ok(
      build.line.includes(`--config profile.release.package.${crate}.debug-assertions=true`),
    );
  }
  // The program that makes the bundle comes from the same build.
  assert.ok(build.line.includes("-p desk-shell -p desk-shell-bundle --bins"));
  assert.deepEqual(
    host.calls.map(({ line }) => line).filter((line) => line.includes("release/desk-shell-bundle")),
    ["thin", "fat"].map((name) => {
      const target = join(folder, name);
      return `${join(target, "release/desk-shell-bundle")} ${join(target, "bundle")} release`;
    }),
  );
  // A packaged shell takes no word from the spec about where its files are.
  assert.ok(!("DESK_PACKAGED_SHELL" in build.env));
  assert.ok(!host.calls.some(({ line }) => line.includes("--bench")), "the rest is not run again");
  assert.deepEqual(results(host).thin, {
    ...measured,
    startup: { load: 1, readyMs: 900.4, firstFrameMs: 950.6 },
  });
});

test("nothing starts without the CEF that is here, or for a candidate there is not", async () => {
  for (const [args, env] of [
    [[], {}],
    [[], { CEF_PATH: "/empty" }],
    [["--only", "quick"], { CEF_PATH: "/cef" }],
    [["--startup", "thin,quick"], { CEF_PATH: "/cef" }],
  ]) {
    const host = machine({ env });
    assert.equal(await releaseProfile(args, host), 2);
    assert.deepEqual(host.calls, []);
    assert.deepEqual(host.removed, []);
    assert.equal(host.shown.length, 1);
  }
});

test("the release build's profile is written down with its ADR, and a panic unwinds", () => {
  const manifest = readFileSync(join(repository, "Cargo.toml"), "utf8");
  const [, comment, profile] =
    /((?:^#.*\n)*)^\[profile\.release\]\n((?:(?!\[).*\n?)*)/mu.exec(manifest) ?? [];
  assert.ok(profile, "Cargo.toml has [profile.release]");
  const adr = /\bADR (\d{4})\b/u.exec(comment)?.[1];
  assert.ok(adr, "the comment of [profile.release] names its ADR");
  assert.ok(
    readdirSync(join(repository, "docs/adr")).some((name) => name.startsWith(`${adr}-`)),
    `docs/adr has no ADR ${adr}`,
  );
  // The shell catches panics (desktop/desk/shell/src/contained): an abort would end the desk.
  assert.doesNotMatch(profile, /^panic = "abort"/mu);
});

test("a package is built with that profile, so its crash reports name functions", () => {
  const set = execFileSync("bash", ["-euc", "source scripts/package-build-env.sh; env"], {
    cwd: repository,
    encoding: "utf8",
  });
  assert.doesNotMatch(set, /^CARGO_PROFILE_/mu);
});

test("packaging drops inherited profile overrides and keeps other Cargo settings", () => {
  const names = execFileSync("bash", ["-euc", "source scripts/package-build-env.sh; compgen -e"], {
    cwd: repository,
    encoding: "utf8",
    env: {
      ...process.env,
      CARGO_PROFILE_DEV_DEBUG: "0",
      CARGO_PROFILE_TEST_DEBUG: "0",
      CARGO_PROFILE_RELEASE_STRIP: "symbols",
      CARGO_BUILD_JOBS: "2",
    },
  }).split(/\r?\n/u);
  assert.deepEqual(
    names.filter((name) => name.startsWith("CARGO_PROFILE_")),
    [],
  );
  assert.ok(names.includes("CARGO_BUILD_JOBS"));
});
