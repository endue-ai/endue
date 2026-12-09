// What moves files or makes images: build an image from a Dockerfile (DOCK-20) with its output in
// the pane, and copy a path out of a container or a file into one (DOCK-22). From the keyboard each
// asks for what it needs through the palette; agents and the drop target name it all.

import { basics } from "./actions.js";
import { errorText, faulty } from "./errors.js";
import { buildArgs, createBuildProgress } from "./images.js";
import { t } from "./words.js";

/**
 * @typedef {import("./actions.js").Deps} Deps
 * @typedef {import("./actions.js").Args} Args
 * @typedef {{ copyOut(args: Args, dest: string): Promise<{ words: string, said: string }>,
 *   copyIn(args: Args, source: string): Promise<{ words: string, said: string }>, folder(): string | undefined }} Files
 */

const messageOf = (/** @type {unknown} */ error) =>
  error instanceof Error ? error.message : String(error);

/**
 * @param {Deps} deps
 * @param {Files} files The pane's copies.
 */
export function createOps(deps, files) {
  const { done } = basics(deps);

  /** Ask for text; nothing (or cancel) ends the command as cancelled. */
  const ask = async (
    /** @type {string} */ title,
    /** @type {string} */ placeholder,
    /** @type {string} */ none,
    empty = false,
  ) => {
    const answer = await deps.pick(title, [], true, placeholder);
    if (answer === undefined || (!empty && answer.trim() === "")) throw deps.cancelled(none);
    return answer.trim();
  };

  /** @param {Args} [args] `{ dockerfile, tag?, context?, pull?, noCache? }`; asked for when absent. */
  const build = async (args = {}) => {
    /** @type {Parameters<typeof buildArgs>[0]} */
    let spec = args;
    if (args.dockerfile === undefined) {
      const dockerfile = await ask(
        t("act.build.which"),
        t("act.build.whichPlaceholder"),
        "Nothing was built.",
      );
      const tag = await ask(
        t("act.build.tag"),
        t("act.build.tagPlaceholder"),
        "Nothing was built.",
        true,
      );
      spec = { dockerfile, tag };
    }
    const { args: argv, cwd } = buildArgs(spec);
    const label = typeof spec.tag === "string" && spec.tag !== "" ? spec.tag : cwd;
    const progress = createBuildProgress();
    const job = deps.track(t("act.build.title", { label }), progress);
    deps.say(t("act.build.start", { label }));
    try {
      await deps.docker(argv, { cwd, timeoutMs: 0, onLine: job.line });
    } catch (error) {
      if (/** @type {{ cancelled?: boolean }} */ (error)?.cancelled) {
        job.end("failed", t("error.cancelled"));
        throw error;
      }
      const built = progress.progress().error;
      const why = built || messageOf(error);
      job.end("failed", built || errorText(error));
      throw faulty(`The build failed: ${why.replace(/\.$/, "")}.`, "buildFailed", {
        why: (built || errorText(error)).replace(/\.$/, ""),
      });
    }
    job.end("done");
    return done(`Built ${label}.`, t("act.build.done", { label }));
  };

  /** @param {Args} [args] `{ container?, path, dest? }`: the destination is asked for when absent. */
  const copyOut = async (args = {}) => {
    if (args.path === undefined)
      throw faulty("Say which path of the container to copy out.", "sayPath");
    const dest =
      typeof args.dest === "string"
        ? args.dest
        : await ask(
            t("act.copyOut.which", { path: String(args.path) }),
            t("act.copyOut.placeholder"),
            "Nothing was copied.",
          );
    deps.say(t("act.copy.start", { path: String(args.path) }));
    const { words, said } = await files.copyOut(args, dest);
    deps.say(said);
    return words;
  };

  /** @param {Args} [args] `{ container?, source?, path? }`: into the folder the Files tab shows. */
  const copyIn = async (args = {}) => {
    const into = typeof args.path === "string" ? args.path : (files.folder() ?? "/");
    const source =
      typeof args.source === "string"
        ? args.source
        : await ask(
            t("act.copyIn.which", { into }),
            t("act.copyIn.placeholder"),
            "Nothing was copied.",
          );
    deps.say(t("act.copy.start", { path: source }));
    const { words, said } = await files.copyIn({ ...args, path: into }, source);
    deps.say(said);
    return words;
  };

  return { build, copyOut, copyIn };
}
