// The commands of `just verify`, in tracks: a track's commands run one after another, the tracks side
// by side. They are the recipes' own commands, so a line added to one of those runs here too.

import { spawnSync } from "node:child_process";

/** @typedef {{ name: string, line: string, after?: string }} Command `after`: whose build it waits for */

/**
 * The commands of the recipe `name` as just would run them, without what it depends on.
 * @param {string} name
 * @param {string} cwd
 */
export function recipe(name, cwd) {
  const said = spawnSync("just", ["--dry-run", "--no-deps", name], { cwd, encoding: "utf8" });
  if (said.status !== 0) throw new Error(said.stderr || `just did not start: ${said.error}`);
  return said.stderr.split("\n").filter(Boolean);
}

/** Keeps for the next worktree what the command before it built (ADR 0940), and stays with that one. */
const KEEPS = "node scripts/warm-target.mjs give";

/** What a command is called in the list: `biome ci .`, `tsc -p e2e/tsconfig.json`. @param {string} line */
const named = (line) =>
  /^if command -v ([\w-]+)/.exec(line)?.[1] ??
  line.replace(/^(?:cargo|node|pnpm exec) (?:scripts\/)?/, "").replace(/ --.*$/, "");

/** @param {string[]} lines */
function commands(lines) {
  /** @type {Command[]} */
  const all = [];
  for (const line of lines) {
    const last = all.at(-1);
    if (last && line.startsWith(KEEPS)) last.line += ` && ${line}`;
    else all.push({ name: named(line), line });
  }
  return all;
}

/** @param {Command} command */
const isLint = ({ line }) => line.startsWith("cargo clippy");
/** @param {Command} command */
const flags = ({ line }) => / -- (.*?)(?: && |$)/.exec(line)?.[1] ?? "";

/** The lints, those with the same flags in a row: after others clippy checks every crate again. @param {Command[]} all */
const alike = (all) => {
  const lints = all.filter(isLint);
  return [...new Set(lints.map(flags))].flatMap((of) => lints.filter((one) => flags(one) === of));
};

/**
 * The tracks for `needs` (plan.mjs). A command with `after` waits until that one's build is done, for
 * cargo builds one at a time in a folder; the tests it then runs do not hold the folder.
 * @param {{ check: string[], shell: string[] }} recipes the lines of `just check` and `just check-shell`
 * @param {ReturnType<typeof import("./plan.mjs").plan>} needs
 * @returns {Command[][]}
 */
export function tracks({ check, shell }, needs) {
  const checks = commands(check);
  const all = checks.filter((one) => !isLint(one)).map((one) => [one]);
  all.push([{ name: "the scripts' tests", line: "node --test scripts/*.test.mjs" }]);
  // Without what these depend on, which `just verify` has done by now.
  const tests = { name: "just test-rust", line: "just --no-deps test-rust" };
  if (needs.rust) all.push([tests]);
  const shells = needs.shell ? commands(shell) : [];
  const lints = alike([...(needs.rust ? checks : []), ...shells]);
  /** @type {Command[]} */
  const cargo = lints.map(({ line }, at) => ({ name: `clippy ${at + 1}`, line }));
  if (needs.rust && cargo[0]) cargo[0].after = tests.name;
  cargo.push(...shells.filter((one) => !isLint(one)));
  if (needs.systems)
    cargo.push({ name: "just check-targets", line: "just --no-deps check-targets" });
  if (cargo.length > 0) all.push(cargo);
  // Beside cargo there is room for one of these, with half of the computer: with both of them at once, or
  // one with all of it, tests of all three ran out of time.
  const web = [];
  if (needs.vitest) {
    const workers = needs.rust ? " --maxWorkers=50%" : "";
    web.push({ name: "vitest", line: `pnpm exec vitest run${workers}` });
  }
  if (needs.pages.length > 0) {
    const specs = needs.pages === "all" ? [] : needs.pages;
    web.push({ name: "just test-e2e", line: ["just test-e2e", ...specs].join(" ") });
  }
  if (web.length > 0) all.push(web);
  return all;
}

/**
 * Run `tracks`. A failed command stops none of the others.
 * @param {Command[][]} tracks
 * @param {(command: Command, built: () => void) => Promise<unknown>} run runs one to its end, and calls
 *   `built` once its build is done
 */
export async function runAll(tracks, run) {
  /** @type {Map<string, PromiseWithResolvers<void>>} */
  const marks = new Map();
  /** @param {string} name */
  const mark = (name) => {
    const known = marks.get(name) ?? Promise.withResolvers();
    marks.set(name, known);
    return known;
  };
  await Promise.all(
    tracks.map(async (track) => {
      for (const command of track) {
        if (command.after) await mark(command.after).promise;
        const { resolve } = mark(command.name);
        await run(command, resolve);
        // One that ended has built, or never will.
        resolve();
      }
    }),
  );
}
