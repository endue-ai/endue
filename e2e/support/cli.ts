// The `desk` CLI beside the app, for specs that read or write the desk from outside it: the one
// `just build-shell` builds with the app, or the binary `DESK_CLI` names, run with the spec's HOME,
// so it finds the app's data folder and socket under it (support/driver.ts).
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { HOME_VAR } from "./driver";

const root = fileURLToPath(new URL("../..", import.meta.url));
const program = process.platform === "win32" ? "desk.exe" : "desk";

/** The CLI binary. */
export function deskCli(): string {
  const built = resolve(root, process.env.CARGO_TARGET_DIR || "target", "debug", program);
  const cli = process.env.DESK_CLI ? resolve(process.env.DESK_CLI) : built;
  if (!existsSync(cli))
    throw new Error(`no desk CLI at ${cli}: run \`just build-shell\` first, or set DESK_CLI`);
  return cli;
}

/** Run `desk <args>` as the spec's person: its HOME, no XDG_* or DESK_* of the runner's. */
export function desk(args: string[]): { status: number; stdout: string; stderr: string } {
  const home = process.env[HOME_VAR];
  if (!home) throw new Error(`${HOME_VAR} is not set: run the specs through just test-app-e2e`);
  const env: NodeJS.ProcessEnv = {};
  for (const [key, value] of Object.entries(process.env))
    if (!/^(XDG_|DESK_)/.test(key)) env[key] = value;
  env.HOME = home;
  const run = spawnSync(deskCli(), args, { env, encoding: "utf8" });
  return { status: run.status ?? -1, stdout: run.stdout ?? "", stderr: run.stderr ?? "" };
}

/** `desk <args>` that must succeed: its stdout. */
export function deskOk(args: string[]): string {
  const run = desk(args);
  if (run.status !== 0)
    throw new Error(`desk ${args.join(" ")} exited ${run.status}: ${run.stderr || run.stdout}`);
  return run.stdout;
}
