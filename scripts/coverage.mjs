#!/usr/bin/env node
// coverage: how many of each crate's lines the Rust tests run, the least first (#929).
//
//   node scripts/coverage.mjs   (just coverage)
//
// The compiler counts the lines (`-C instrument-coverage`) and its own llvm-tools read the counts.
// It prints one row for each default member of the workspace, writes the same table to
// coverage/table.md and every line to coverage/html/index.html. It builds in target/coverage.

import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

/** What of a crate's folder is not its own code: its tests, what is generated, how it is built. */
const NOT_OWN =
  /^(?:benches|examples)\/|^build\.rs$|(?:^|\/)tests\/|(?:^|\/)(?:generated|tests?)\.rs$|_tests?\.rs$/;
/** The same for the report of each line, by whole path. */
const NOT_SHOWN = String.raw`/(tests|benches|target|\.cargo)/|^/rustc/|(/|_)(generated|tests?|build)\.rs$`;

/**
 * A row for each default member, the one covered least first and one with no line last.
 * @param {{ data: Array<{ files: Array<{ filename: string, summary: { lines: { count: number, covered: number } } }> }> }} report
 *   what `llvm-cov export` prints
 * @param {{ packages: Array<{ id: string, name: string, manifest_path: string }>, workspace_default_members: string[] }} metadata
 *   what `cargo metadata` prints
 */
export function rowsOf(report, metadata) {
  const rows = metadata.packages
    .filter(({ id }) => metadata.workspace_default_members.includes(id))
    .map(({ name, manifest_path }) => {
      return { dir: dirname(manifest_path), name, lines: 0, covered: 0 };
    });
  for (const { filename, summary } of report.data.flatMap(({ files }) => files)) {
    const row = rows.find(({ dir }) => filename.startsWith(dir + sep));
    if (!row || NOT_OWN.test(relative(row.dir, filename).split(sep).join("/"))) continue;
    row.lines += summary.lines.count;
    row.covered += summary.lines.covered;
  }
  const order = (/** @type {{ lines: number, covered: number }} */ { lines, covered }) =>
    lines === 0 ? 2 : covered / lines;
  return rows
    .map(({ name, lines, covered }) => ({ name, lines, covered }))
    .sort((a, b) => order(a) - order(b) || a.name.localeCompare(b.name));
}

/** The rows as a Markdown table, with one for all of them. @param {ReturnType<typeof rowsOf>} rows */
export function tableOf(rows) {
  const sum = (/** @type {"lines" | "covered"} */ key) =>
    rows.reduce((total, row) => total + row[key], 0);
  const line = ({ name, lines, covered }) => {
    const share = lines === 0 ? "" : ` ${((100 * covered) / lines).toFixed(1)} %`;
    return `| ${name} | ${lines} | ${covered} |${share} |`;
  };
  return [
    "| Crate | Lines | Covered | Share |",
    "| --- | ---: | ---: | ---: |",
    ...rows.map(line),
    line({ name: "All", lines: sum("lines"), covered: sum("covered") }),
    "",
  ].join("\n");
}

/**
 * The recipe.
 * @param {{
 *   root: string,
 *   exists: (path: string) => boolean,
 *   prepare: (wrapper: string, profiles: string) => void,
 *   run: (command: string, args: string[], options?: object) => { status: number | null, stdout: string },
 *   print: (text: string) => void,
 *   write: (path: string, text: string) => void,
 * }} host `prepare` writes the compiler's wrapper and empties the folder of profiles
 * @returns {Promise<number>} the exit code
 */
export async function coverage({ root, exists, prepare, run, print, write }) {
  const sysroot = run("rustc", ["--print", "sysroot"]).stdout.trim();
  const host = /^host: (.+)$/m.exec(run("rustc", ["-vV"]).stdout)?.[1] ?? "";
  const tool = (/** @type {string} */ name) => join(sysroot, "lib/rustlib", host, "bin", name);
  const [profdata, cov] = [tool("llvm-profdata"), tool("llvm-cov")];
  if (!exists(profdata) || !exists(cov)) {
    print("coverage: the compiler's llvm-tools are not here. Add them, then run this again:");
    print("  rustup component add llvm-tools");
    return 1;
  }

  const target = join(root, "target/coverage");
  const [wrapper, profiles] = [join(target, "rustc"), join(target, "profiles")];
  const merged = join(target, "merged.profdata");
  prepare(wrapper, profiles);
  // Options of this cargo alone, so a test that runs cargo itself builds as it always does. The
  // wrapper is for the workspace's own crates. Eight files for each program, which its runs share.
  const cargo = (/** @type {string[]} */ args, options = {}) =>
    run(
      "cargo",
      [
        "test",
        ...args,
        ...["--all-targets", "--all-features", "--target-dir", target],
        ...["--config", `build.rustc-workspace-wrapper=${JSON.stringify(wrapper)}`],
      ],
      { ...options, env: { LLVM_PROFILE_FILE: join(profiles, "%8m.profraw") } },
    );
  const failed = (/** @type {string} */ what) => {
    print(`coverage: ${what}, so there is no table`);
    return 1;
  };

  const built = cargo(["--no-run", "--message-format=json-render-diagnostics"]);
  if (built.status !== 0) return failed("the tests did not build");
  const programs = built.stdout
    .split("\n")
    .filter(Boolean)
    .map((line) => JSON.parse(line).executable)
    .filter(Boolean);
  if (cargo([], { show: true }).status !== 0) return failed("the tests failed");

  // A program that was killed may leave half a file: the rest still counts.
  const merge = ["merge", "-sparse", "-failure-mode=all", "-o", merged, profiles];
  if (run(profdata, merge).status !== 0) return failed("the counts could not be read");
  const [first = "", ...others] = [...new Set(programs)];
  const of = [`-instr-profile=${merged}`, first, ...others.flatMap((path) => ["-object", path])];
  const report = run(cov, ["export", "-format=text", "-summary-only", ...of]);
  const metadata = run("cargo", ["metadata", "--no-deps", "--format-version", "1"]);
  if (report.status !== 0 || metadata.status !== 0) return failed("the counts could not be read");
  const html = ["-format=html", `-output-dir=${join(root, "coverage/html")}`];
  run(cov, ["show", ...html, `-ignore-filename-regex=${NOT_SHOWN}`, ...of]);

  const table = tableOf(rowsOf(JSON.parse(report.stdout), JSON.parse(metadata.stdout)));
  write(join(root, "coverage/table.md"), table);
  print(`\n${table}`);
  print("coverage: coverage/table.md has the table, coverage/html/index.html every line");
  return 0;
}

const path = fileURLToPath(import.meta.url);
if (process.argv[1] && resolve(process.argv[1]) === path) {
  process.exitCode = await coverage({
    root: resolve(dirname(path), ".."),
    exists: existsSync,
    prepare(wrapper, profiles) {
      rmSync(profiles, { recursive: true, force: true });
      mkdirSync(profiles, { recursive: true });
      writeFileSync(wrapper, '#!/bin/sh\nexec "$@" -C instrument-coverage\n', { mode: 0o755 });
    },
    run(command, args, { show = false, env = {} } = {}) {
      const { status, stdout } = spawnSync(command, args, {
        cwd: resolve(dirname(path), ".."),
        env: { ...process.env, ...env },
        encoding: "utf8",
        maxBuffer: 2 ** 30,
        stdio: ["ignore", show ? "inherit" : "pipe", "inherit"],
      });
      return { status, stdout: stdout ?? "" };
    },
    print: (text) => console.log(text),
    write(file, text) {
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, text);
    },
  });
}
