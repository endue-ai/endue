// `create-app <folder>`: arguments in, an app folder and the next commands out.

import { basename, resolve } from "node:path";
import { parseArgs } from "node:util";
import { installLocalUi, localAppsDir } from "./install";
import { isKind, KINDS, type Kind, type TemplateKind } from "./kinds";
import { checkId, defaultId, defaultName } from "./names";
import { renderApp } from "./template";
import { FolderError, writeApp } from "./write";

const NAMES = Object.keys(KINDS) as TemplateKind[];

export const USAGE = [
  `usage: create-app <folder> [--kind ${NAMES.join("|")}] [--id <id>]`,
  "                     [--name <name>] [--description <text>]",
  "                     [--preset visualization]",
  "       create-app install <folder> [--apps-dir <folder>]",
  "",
  "Creates an endue app in <folder>, which must be missing or empty, with one test.",
  "",
  "  --kind <kind>         what the app is (default: ui):",
  ...NAMES.map((name) => `                          ${name.padEnd(10)} ${KINDS[name].about}`),
  "  --id <id>             manifest id, lowercase reverse-domain (default: local.<folder>)",
  "  --name <name>         display name (default: the folder name as words)",
  "  --description <text>  one sentence about what the app does",
  "  --preset visualization  a web-only chart with editable data and agent commands",
  "  install <folder>     add a local.* UI app to this user's Desk",
].join("\n");

/** Where the command runs and where it reports. */
export interface Io {
  cwd: string;
  out(line: string): void;
  err(line: string): void;
  /** @deprecated The test host resolves its checkout at runtime. */
  desk?: string;
}

/** Run the command. Exit codes, as in `endue`: 0 ok, 1 the folder was not written, 2 usage. */
export async function main(argv: readonly string[], io: Io): Promise<number> {
  if (argv[0] === "install") return install(argv.slice(1), io);
  let parsed: ReturnType<typeof parse>;
  try {
    parsed = parse(argv);
  } catch (error) {
    return usageError(io, (error as Error).message);
  }
  const { values, positionals } = parsed;
  if (values.help) {
    io.out(USAGE);
    return 0;
  }
  const [folder, ...extra] = positionals;
  if (folder === undefined) return usageError(io, "missing <folder>");
  if (extra.length > 0) return usageError(io, `unexpected argument ${extra.join(" ")}`);

  const kind = values.kind ?? "ui";
  if (!isKind(kind)) return usageError(io, `kind ${kind} is not one of ${NAMES.join(", ")}`);
  const preset = values.preset;
  if (preset !== undefined && (preset !== "visualization" || kind !== "ui")) {
    return usageError(io, "--preset visualization requires a UI app");
  }

  const dir = resolve(io.cwd, folder);
  const id = values.id ?? defaultId(basename(dir));
  const idProblem = checkId(id);
  if (idProblem) return usageError(io, idProblem);
  const name = values.name ?? defaultName(basename(dir));
  if (name.trim() === "") return usageError(io, "name is empty");

  try {
    await writeApp(dir, renderApp({ id, name, description: values.description, kind, preset }));
  } catch (error) {
    const reason = error instanceof FolderError ? error.message : "could not write the app folder";
    io.err(`create-app: ${reason}`);
    return 1;
  }

  io.out(`Created ${id}.`);
  io.out("Run these commands from the new app folder.");
  const { build, dev, after }: Kind = KINDS[kind];
  if (build) {
    io.out("  rustup target add wasm32-wasip2");
    io.out("  cargo build --release");
  }
  io.out("  endue app validate .");
  io.out("  endue app test .");
  if (kind === "ui" && id.startsWith("local.")) {
    io.out("To add it to Desk, run create-app install . and reopen Desk.");
  }
  if (dev) {
    io.out("To launch the dev app, set DESK_REPO to your endue checkout and run:");
    io.out('  DESK_DEV_APPS="$PWD" just --justfile "$DESK_REPO/justfile" dev');
  }
  for (const line of after?.(id) ?? []) io.out(line);
  if (values.id === undefined) {
    io.out("");
    io.out(`Change the id in app.json to a reverse-domain id you own before you publish.`);
  }
  return 0;
}

function parse(argv: readonly string[]) {
  return parseArgs({
    args: [...argv],
    allowPositionals: true,
    strict: true,
    options: {
      kind: { type: "string" },
      id: { type: "string" },
      name: { type: "string" },
      description: { type: "string" },
      preset: { type: "string" },
      help: { type: "boolean", short: "h" },
    },
  });
}

async function install(argv: readonly string[], io: Io): Promise<number> {
  try {
    const { values, positionals } = parseArgs({
      args: [...argv],
      allowPositionals: true,
      options: { "apps-dir": { type: "string" }, help: { type: "boolean", short: "h" } },
    });
    if (values.help) {
      io.out(USAGE);
      return 0;
    }
    if (positionals.length !== 1 || !positionals[0]) {
      return usageError(io, "install requires one <folder>");
    }
    const apps = values["apps-dir"] ? resolve(io.cwd, values["apps-dir"]) : localAppsDir();
    const installed = await installLocalUi(resolve(io.cwd, positionals[0]), apps);
    io.out(`Installed at ${installed}. Reopen Desk and open the app from the launcher.`);
    return 0;
  } catch (error) {
    io.err(`create-app: ${error instanceof Error ? error.message : String(error)}`);
    return 1;
  }
}

function usageError(io: Io, message: string): number {
  io.err(`create-app: ${message}`);
  io.err("");
  io.err(USAGE);
  return 2;
}
