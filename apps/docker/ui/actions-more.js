// What the Docker surface does to volumes, networks, Compose projects and the engine as a whole:
// remove (one or every marked) and prune volumes and networks; up, down, start, stop, restart and
// pull a Compose project; prune the system. Same rules as actions.js: names checked, the
// irreversible confirmed with a preview of what goes, a sentence and a refresh at the end.

import { basics, names, reclaimed, reclaimedSaid } from "./actions.js";
import { faulty, orSay } from "./errors.js";
import { composeBase } from "./logs.js";
import { previewNetworks, previewSystem, previewVolumes } from "./preview.js";
import { objectRef, projectName } from "./refs.js";
import { t } from "./words.js";

/**
 * @typedef {import("./actions.js").Deps} Deps
 * @typedef {import("./actions.js").Args} Args
 * @typedef {{ name: string, files: string[] }} ProjectRef
 */

/** The folder a file is in: Compose reads `.env` and relative paths from there. */
export function folderOf(/** @type {string} */ path) {
  const cut = path.lastIndexOf("/");
  return cut <= 0 ? "/" : path.slice(0, cut);
}

/** An absolute path to a Compose file. */
function composeFile(/** @type {unknown} */ value) {
  if (typeof value !== "string" || !value.startsWith("/") || value.includes("\0"))
    throw faulty(
      `The Compose file ${JSON.stringify(value)} is not an absolute path.`,
      "composeFile",
      { value: JSON.stringify(value) },
    );
  return value;
}

/**
 * @param {Deps} deps
 * @param {{ project(name: string): ProjectRef | undefined }} known The projects `compose ls` listed.
 */
export function createMoreActions(deps, known) {
  const { docker } = deps;
  const { ensure, done, target, bulk } = basics(deps);
  /** A preview for the question, only when the question is asked. */
  const preview = (/** @type {() => Promise<string>} */ read) =>
    deps.settings().confirm ? read().catch(() => undefined) : Promise.resolve(undefined);

  /** @param {Args} args */
  const volume = (args) => {
    const found = target(args, "volume", "volume");
    return objectRef("named" in found ? found.named : found.name, "The volume");
  };

  /** Marked objects of a kind, when more than one is (a single mark acts like the cursor). */
  const marks = (/** @type {Args} */ args, /** @type {string} */ kind) =>
    args[kind] === undefined ? deps.marked().filter((item) => item.kind === kind) : [];

  /** @param {Args} [args] */
  const removeVolume = async (args = {}, reviewed = false) => {
    const marked = /** @type {Array<{ kind: "volume", name: string }>} */ (marks(args, "volume"));
    if (marked.length > 1) {
      const targets = marked.map((item) => ({ ref: item.name, name: item.name, state: "", item }));
      if (!reviewed)
        await ensure(
          t("act.removeVolume.many", {
            count: targets.length,
            names: names(targets.map((x) => x.name)),
          }),
          t("act.removeVolume.yesMany", { count: targets.length }),
        );
      return bulk(
        targets,
        { past: "Removed", verb: "remove" },
        "volume",
        (x) => docker(["volume", "rm", "--", x.ref]),
        false,
      );
    }
    const name = volume(args);
    if (!reviewed)
      await ensure(t("act.removeVolume.one", { name }), t("act.removeVolume.yesOne", { name }));
    await orSay(t("act.not.remove", { target: name }), docker(["volume", "rm", "--", name]));
    return done(`Removed the volume ${name}.`, t("act.removeVolume.done", { name }));
  };

  /** @param {Args} [args] `all: true` takes named volumes too, not only anonymous ones. */
  const pruneVolumes = async (args = {}, reviewed = false) => {
    const all = args.all === true;
    if (!reviewed)
      await ensure(
        all ? t("act.pruneVolumes.all") : t("act.pruneVolumes.anonymous"),
        t("act.removeThem"),
        await preview(() => previewVolumes(docker, all)),
      );
    const { stdout } = await docker(["volume", "prune", "-f", ...(all ? ["-a"] : [])], {
      timeoutMs: 0,
    });
    return done(
      reclaimed(stdout, "No volume was removed."),
      reclaimedSaid(stdout, "act.pruneVolumes.none"),
    );
  };

  /** @param {Args} [args] */
  const removeNetwork = async (args = {}, reviewed = false) => {
    const marked =
      /** @type {Array<{ kind: "network", id: string, name: string, builtin: boolean }>} */ (
        marks(args, "network")
      ).filter((n) => !n.builtin);
    if (marked.length > 1) {
      const targets = marked.map((item) => ({ ref: item.id, name: item.name, state: "", item }));
      if (!reviewed)
        await ensure(
          t("act.removeNetwork.many", {
            count: targets.length,
            names: names(targets.map((x) => x.name)),
          }),
          t("act.removeNetwork.yesMany", { count: targets.length }),
        );
      return bulk(
        targets,
        { past: "Removed", verb: "remove" },
        "network",
        (x) => docker(["network", "rm", "--", x.ref]),
        false,
      );
    }
    const found = target(args, "network", "network");
    const ref = objectRef("named" in found ? found.named : found.id, "The network");
    const name = "named" in found ? found.named : found.name;
    if (["bridge", "host", "none"].includes(name))
      throw faulty(
        `${name} is one of the engine's own networks and cannot be removed.`,
        "ownNetwork",
        { name },
      );
    if (!reviewed)
      await ensure(t("act.removeNetwork.one", { name }), t("act.removeNetwork.yesOne", { name }));
    await orSay(t("act.not.remove", { target: name }), docker(["network", "rm", "--", ref]));
    return done(`Removed the network ${name}.`, t("act.removeNetwork.done", { name }));
  };

  const pruneNetworks = async (_args = {}, reviewed = false) => {
    if (!reviewed)
      await ensure(
        t("act.pruneNetworks.ask"),
        t("act.removeThem"),
        await preview(() => previewNetworks(docker)),
      );
    const { stdout } = await docker(["network", "prune", "-f"]);
    const gone = stdout.split("\n").filter((line) => line.trim() !== "" && !/^Deleted/.test(line));
    return done(
      gone.length
        ? `Removed ${gone.length} network${gone.length === 1 ? "" : "s"}.`
        : "No network was removed.",
      gone.length
        ? t("act.pruneNetworks.done", { count: gone.length })
        : t("act.pruneNetworks.none"),
    );
  };

  /**
   * The project a command is about: named (and known to `compose ls`), selected, or a Compose file.
   * @param {Args} args
   * @returns {ProjectRef & { file?: string }}
   */
  const project = (args) => {
    if (args.file !== undefined && args.project === undefined) {
      const file = composeFile(args.file);
      return { name: "", files: [file], file };
    }
    const found = target(args, "project", "project");
    if (!("named" in found)) return { name: found.name, files: found.files };
    const name = projectName(found.named);
    return known.project(name) ?? { name, files: [] };
  };

  /** `docker compose -p NAME [-f FILE]…` (a file alone lets Compose name the project). */
  const base = (/** @type {ProjectRef} */ ref, /** @type {boolean} */ withFiles) => {
    const files = withFiles ? ref.files.flatMap((file) => ["-f", file]) : [];
    if (ref.name === "") return ["compose", "--ansi", "never", ...files];
    return [...composeBase(ref.name), ...files];
  };

  /**
   * Where compose runs: next to the files it reads, else at the root, so a compose file in some
   * other working folder is never picked up for a project named by its labels.
   */
  const where = (/** @type {ProjectRef} */ ref, /** @type {boolean} */ withFiles) =>
    withFiles && ref.files[0] ? { cwd: folderOf(ref.files[0]) } : { cwd: "/" };

  /** How a project reads: its name, or for a file Compose names itself, the folder it is in. */
  const label = (/** @type {ProjectRef & { file?: string }} */ ref) =>
    ref.name || `the project in ${folderOf(ref.file ?? "")}`;
  /** The same for the person, in the desk's language. */
  const labelSaid = (/** @type {ProjectRef & { file?: string }} */ ref) =>
    ref.name || t("act.project.inFolder", { folder: folderOf(ref.file ?? "") });

  /** @param {Args} [args] */
  const up = async (args = {}) => {
    const ref = project(args);
    if (ref.files.length === 0)
      throw faulty(
        `Compose does not know where ${ref.name}'s files are: up it with a file.`,
        "noFilesUp",
        { name: ref.name },
      );
    deps.say(t("act.up.start", { project: labelSaid(ref) }));
    await orSay(
      t("act.not.up", { target: labelSaid(ref) }),
      docker([...base(ref, true), "up", "-d"], { ...where(ref, true), timeoutMs: 0 }),
    );
    return done(`${label(ref)} is up.`, t("act.up.done", { project: labelSaid(ref) }));
  };

  /** @param {Args} [args] `volumes: true` also removes the project's named volumes. */
  const down = async (args = {}, reviewed = false) => {
    const ref = project(args);
    const volumes = args.volumes === true;
    if (!reviewed)
      await ensure(
        volumes
          ? t("act.down.withVolumes", { project: labelSaid(ref) })
          : t("act.down.ask", { project: labelSaid(ref) }),
        t("act.down.yes", { project: labelSaid(ref) }),
      );
    const argv = [...base(ref, ref.name === ""), "down", ...(volumes ? ["-v"] : [])];
    await orSay(
      t("act.not.down", { target: labelSaid(ref) }),
      docker(argv, { ...where(ref, ref.name === ""), timeoutMs: 0 }),
    );
    return done(`${label(ref)} is down.`, t("act.down.done", { project: labelSaid(ref) }));
  };

  /**
   * @param {"start" | "stop" | "restart"} verb
   * @param {string} past
   */
  const verb =
    (verb, past) =>
    async (/** @type {Args} */ args = {}) => {
      const ref = project(args);
      const timed =
        verb === "stop" || verb === "restart" ? ["-t", String(deps.settings().stopTimeout)] : [];
      const argv = [...base(ref, ref.name === ""), verb, ...timed];
      await orSay(
        t(`act.not.${verb}`, { target: labelSaid(ref) }),
        docker(argv, { ...where(ref, ref.name === ""), timeoutMs: 0 }),
      );
      return done(`${past} ${label(ref)}.`, t(`act.compose.${verb}`, { project: labelSaid(ref) }));
    };

  /** @param {Args} [args] */
  const pull = async (args = {}) => {
    const ref = project(args);
    if (ref.files.length === 0)
      throw faulty(
        `Compose does not know where ${ref.name}'s files are: pull it with a file.`,
        "noFilesPull",
        { name: ref.name },
      );
    deps.say(t("act.composePull.start", { project: labelSaid(ref) }));
    await orSay(
      t("act.not.pull", { target: labelSaid(ref) }),
      docker([...base(ref, true), "pull"], { ...where(ref, true), timeoutMs: 0 }),
    );
    return done(
      `Pulled ${label(ref)}'s images.`,
      t("act.composePull.done", { project: labelSaid(ref) }),
    );
  };

  /** @param {Args} [args] `volumes: true` also removes anonymous volumes; `all: true` unused images. */
  const pruneSystem = async (args = {}, reviewed = false) => {
    const volumes = args.volumes === true;
    const all = args.all === true;
    if (!reviewed)
      await ensure(
        t(`act.pruneSystem.${all ? "all" : "dangling"}${volumes ? "Volumes" : ""}`),
        t("act.pruneSystem.yes"),
        await preview(() => previewSystem(docker, { all, volumes })),
      );
    const { stdout } = await docker(
      ["system", "prune", "-f", ...(all ? ["-a"] : []), ...(volumes ? ["--volumes"] : [])],
      { timeoutMs: 0 },
    );
    return done(
      reclaimed(stdout, "Nothing needed cleaning up."),
      reclaimedSaid(stdout, "act.pruneSystem.none"),
    );
  };

  return {
    removeVolume,
    pruneVolumes,
    removeNetwork,
    pruneNetworks,
    up,
    down,
    composeStart: verb("start", "Started"),
    composeStop: verb("stop", "Stopped"),
    composeRestart: verb("restart", "Restarted"),
    composePull: pull,
    pruneSystem,
  };
}
