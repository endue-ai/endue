// Selection commands delegate to the owning app; only system reveal uses a bridge grant here.
import { folderOf, patternOf } from "./tree.js";
import { Failure, note, t } from "./words.js";

/** @typedef {import("@endue-ai/app-sdk").AppContext} AppContext */
/** @typedef {import("./tree.js").Row} Row */
const codeOf = (/** @type {unknown} */ error) => /** @type {{ code?: string }} */ (error)?.code;

/**
 * @param {AppContext["bridge"]} bridge
 * @param {AppContext["commands"]} commands
 * @param {{ selected(): Row | undefined, open(row: Row): Promise<unknown>, say(text: string | Error): void,
 *   reach?(path: string): Promise<Row | undefined>, rootOf?(path: string): string | undefined }} deps
 * Each command acts on `path` when the call names one (revealed first, as an agent names it), else
 * on the selection.
 */
export function contextActions(bridge, commands, { selected, open, say, reach, rootOf }) {
  /** @type {Row | undefined} */
  let named;
  const picked = () => {
    const row = named ?? selected();
    if (!row || row.kind === "more")
      throw new Failure("error.selectEntry", {}, "Select a file or folder first.");
    return row;
  };
  const folder = () => {
    const path = folderOf(picked());
    if (!path)
      throw new Failure("error.noFolder", {}, "The selected file has no containing folder.");
    return path;
  };
  const invoke = async (
    /** @type {string} */ provider,
    /** @type {() => Promise<unknown>} */ run,
  ) => {
    try {
      return await run();
    } catch (error) {
      const name = t(`provider.${provider}`);
      throw codeOf(error) === "unknown_command"
        ? new Failure("error.unavailable", { name }, `${provider} is not available.`, error)
        : new Failure("error.provider", { name }, `${provider} could not do this.`, error);
    }
  };
  const reveal = async () => {
    const { path } = picked();
    // Bridge path scopes use wildcards. Do not turn a literal filename into a broader grant.
    if (/[*?]/u.test(path))
      throw new Failure(
        "error.wildcard",
        {},
        "Cannot request an exact reveal grant for a path with wildcard characters.",
      );
    const root = rootOf?.(path);
    const paths = root && !/[*?]/u.test(root) ? [root, patternOf(root)] : [path];
    const scope = { permission: /** @type {const} */ ("shell:open"), paths };
    const params = { target: path, reveal: true, scope };
    // shell.open asks through the core. A refusal is final, not a reason to ask again.
    return bridge.call("shell.open", params).catch((error) => {
      const said = `Could not show ${path} in the system file manager.`;
      throw new Failure("error.revealFailed", { path }, said, error);
    });
  };
  /** @param {() => Promise<unknown>} run */
  const at =
    (run) =>
    async (/** @type {Record<string, unknown>} */ a = {}) => {
      const path = typeof a.path === "string" && a.path !== "" ? a.path : undefined;
      named = path !== undefined && reach ? await reach(path) : undefined;
      if (path !== undefined && !named)
        throw new Failure(
          "error.notInFolders",
          { path },
          `${path} is not in the explorer's folders.`,
        );
      try {
        return await run();
      } finally {
        named = undefined;
      }
    };
  const actions = {
    "endue.explorer.open-selected": async () => open(picked()),
    "endue.explorer.copy-path": async () => {
      const { path } = picked();
      try {
        await navigator.clipboard.writeText(path);
        say(note("said.pathCopied", {}, "Path copied."));
      } catch {
        say(path);
      }
    },
    "endue.explorer.terminal-here": async () => {
      const cwd = folder();
      return invoke("Terminal", () => commands.run("endue.terminal.new", { cwd }));
    },
    "endue.explorer.git-here": async () => {
      const path = folder();
      return invoke("Git", () => commands.run("endue.git.status", { path }));
    },
    "endue.explorer.show-in-file-manager": reveal,
  };
  return Object.fromEntries(Object.entries(actions).map(([id, run]) => [id, at(run)]));
}
