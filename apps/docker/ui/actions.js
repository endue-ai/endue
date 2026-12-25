// What the Docker surface does to containers and images: start, stop, restart, pause, unpause, kill
// and remove a container (or every marked one, DOCK-19), run one from an image, pull with progress,
// remove and prune images with a preview of what goes. Every action checks its names (refs.js),
// confirms what cannot be undone through the desk's pick, says what happened and ends with a
// refresh. No DOM: the controller hands in what it needs, so the SDK's test host runs it against a
// scripted docker.

import { basics, names } from "./actions-base.js";
import { errorText, faulty, orSay } from "./errors.js";
import { createPullProgress } from "./images.js";
import { previewImages } from "./preview.js";
import { imageRef, listOf, objectRef, runArgs } from "./refs.js";
import { t } from "./words.js";

export { basics, names } from "./actions-base.js";

/**
 * @typedef {import("./actions-base.js").Item} Item
 * @typedef {import("./actions-base.js").Deps} Deps
 * @typedef {import("./actions-base.js").Args} Args
 * @typedef {import("./actions-base.js").Target} Target
 */

/** @param {Deps} deps */
export function createActions(deps) {
  const { docker, say } = deps;
  const { ensure, done, target, many, bulk } = basics(deps);

  /** How a marked container reads as a target. */
  const fromItem = (/** @type {Extract<Item, { kind: "container" }>} */ item) => ({
    ref: item.id,
    name: item.name,
    state: item.state,
    item,
  });

  /** The container a command is about, checked: its id or name and how it reads. */
  const container = (/** @type {Args} */ args) => {
    const found = target(args, "container", "container");
    if ("named" in found) {
      const ref = objectRef(found.named);
      return { ref, name: ref, state: "" };
    }
    return fromItem(found);
  };

  /** One marked container acts alone, by its name; the marks it had go. */
  const single = (/** @type {Args} */ args) => {
    const marked = deps.marked().filter((item) => item.kind === "container");
    if (args.container !== undefined || args.containers !== undefined || marked.length !== 1)
      return container(args);
    deps.setMarks([]);
    return fromItem(/** @type {Extract<Item, { kind: "container" }>} */ (marked[0]));
  };

  const stopTimeout = () => String(deps.settings().stopTimeout);
  /** Waits long enough for docker's own stop timeout, then some. */
  const lifecycleTimeout = () => (deps.settings().stopTimeout + 30) * 1000;

  /**
   * A verb on the container a command is about, or on every one marked or listed. `one` acts on a
   * target already found.
   * @param {"start" | "stop" | "restart" | "pause" | "unpause"} verb
   * @param {string} past
   */
  const lifecycle = (verb, past) => {
    const timed = verb === "stop" || verb === "restart";
    const run = async (/** @type {Target} */ x) => {
      if (timed) deps.expect(x.ref);
      await docker([verb, ...(timed ? ["-t", stopTimeout()] : []), "--", x.ref], {
        timeoutMs: lifecycleTimeout(),
      });
    };
    const one = async (/** @type {Target} */ x) => {
      await orSay(t(`act.not.${verb}`, { target: x.name }), run(x));
      return done(`${past} ${x.name}.`, t(`act.done.${verb}`, { target: x.name }));
    };
    const act = async (/** @type {Args} */ args = {}) => {
      const targets = many(args, "container", "containers", fromItem);
      if (targets)
        return bulk(targets, { past, verb }, "container", run, args.containers !== undefined);
      return one(single(args));
    };
    return Object.assign(act, { one });
  };

  /** @param {Args} [args] */
  const kill = async (args = {}, reviewed = false) => {
    const targets = many(args, "container", "containers", fromItem);
    const run = async (/** @type {Target} */ x) => {
      deps.expect(x.ref);
      await docker(["kill", "--", x.ref]);
    };
    if (targets) {
      if (!reviewed)
        await ensure(
          t("act.kill.many", { count: targets.length, names: names(targets.map((x) => x.name)) }),
          t("act.kill.yesMany", { count: targets.length }),
        );
      return bulk(
        targets,
        { past: "Killed", verb: "kill" },
        "container",
        run,
        args.containers !== undefined,
      );
    }
    const one = single(args);
    if (!reviewed)
      await ensure(t("act.kill.one", { name: one.name }), t("act.kill.yesOne", { name: one.name }));
    await orSay(t("act.not.kill", { target: one.name }), run(one));
    return done(`Killed ${one.name}.`, t("act.done.kill", { target: one.name }));
  };

  /** @param {Args} [args] `volumes: true` also removes their anonymous volumes. */
  const remove = async (args = {}, reviewed = false) => {
    const volumes = args.volumes === true;
    const isLive = (/** @type {string} */ state) =>
      state === "running" || state === "paused" || state === "restarting";
    const run = async (/** @type {Target} */ x) => {
      deps.expect(x.ref);
      const force = isLive(x.state) || args.force === true;
      await docker(["rm", ...(force ? ["-f"] : []), ...(volumes ? ["-v"] : []), "--", x.ref], {
        timeoutMs: lifecycleTimeout(),
      });
    };
    const targets = many(args, "container", "containers", fromItem);
    if (targets) {
      const live = targets.filter((x) => isLive(x.state)).length;
      const stopped = live === 0 ? "" : t("act.remove.stopped", { count: live });
      const also = volumes ? t("act.remove.alsoMany") : "";
      if (!reviewed)
        await ensure(
          [
            t("act.remove.many", {
              count: targets.length,
              names: names(targets.map((x) => x.name)),
            }),
            stopped,
            also,
          ]
            .filter(Boolean)
            .join(" "),
          t("act.remove.yesMany", { count: targets.length }),
        );
      return bulk(
        targets,
        { past: "Removed", verb: "remove" },
        "container",
        run,
        args.containers !== undefined,
      );
    }
    const one = single(args);
    const itsAlso = volumes ? t("act.remove.alsoOne") : "";
    if (!reviewed)
      await ensure(
        [
          isLive(one.state)
            ? t(`act.remove.oneLive.${one.state}`, { name: one.name })
            : t("act.remove.one", { name: one.name }),
          itsAlso,
        ]
          .filter(Boolean)
          .join(" "),
        t("act.remove.yesOne", { name: one.name }),
      );
    await orSay(t("act.not.remove", { target: one.name }), run(one));
    return done(`Removed ${one.name}.`, t("act.done.remove", { target: one.name }));
  };

  /** Pause a running container, unpause a paused one. */
  const togglePause = async (/** @type {Args} */ args = {}) => {
    const targets = many(args, "container", "containers", fromItem);
    if (targets) return targets.every((x) => x.state === "paused") ? unpause(args) : pause(args);
    const one = single(args);
    return one.state === "paused" ? unpause.one(one) : pause.one(one);
  };

  /** The image a command is about: named, selected, or (`ask`) asked for. */
  const image = async (/** @type {Args} */ args, /** @type {string} */ question) => {
    if (args.image !== undefined) {
      const ref = imageRef(args.image);
      return { ref, used: null, label: ref, dangling: false };
    }
    const item = deps.selection();
    if (item?.kind === "image")
      return {
        ref: item.dangling ? item.id : item.ref,
        used: item.containers,
        label: item.ref,
        dangling: item.dangling,
      };
    const typed = await deps.pick(question, [], true, t("act.imagePlaceholder"));
    if (typed === undefined || typed.trim() === "") throw deps.cancelled("Nothing was changed.");
    const ref = imageRef(typed);
    return { ref, used: null, label: ref, dangling: false };
  };

  /** @param {Args} [args] */
  const pull = async (args = {}) => {
    const { ref, dangling } = await image(args, t("act.pull.which"));
    if (dangling) throw faulty("A dangling image has no name to pull by.", "danglingPull");
    say(t("act.pull.start", { ref }));
    const job = deps.track(t("act.pull.title", { ref }), createPullProgress());
    try {
      const pulling = docker(["pull", "--", ref], { timeoutMs: 0, onLine: job.line });
      await orSay(t("act.not.pull", { target: ref }), pulling);
    } catch (error) {
      job.end("failed", errorText(error));
      throw error;
    }
    job.end("done");
    return done(`Pulled ${ref}.`, t("act.pull.done", { ref }));
  };

  /** @param {Args} [args] */
  const removeImage = async (args = {}, reviewed = false) => {
    const marked = args.image === undefined ? deps.marked().filter((i) => i.kind === "image") : [];
    if (marked.length > 1) {
      const items = /** @type {Array<Extract<Item, { kind: "image" }>>} */ (marked);
      const targets = items.map((i) => ({
        ref: i.dangling ? i.id : i.ref,
        name: i.dangling ? i.id.replace(/^sha256:/, "").slice(0, 12) : i.ref,
        state: "",
        item: i,
      }));
      if (!reviewed)
        await ensure(
          t("act.removeImage.many", {
            count: targets.length,
            names: names(targets.map((x) => x.name)),
          }),
          t("act.removeImage.yesMany", { count: targets.length }),
        );
      return bulk(
        targets,
        { past: "Removed", verb: "remove" },
        "image",
        (x) => docker(["image", "rm", "--", x.ref]),
        false,
      );
    }
    const { ref, used, label } = await image(args, t("act.removeImage.which"));
    if (used !== null && used > 0)
      throw faulty(
        `${label} is used by ${used} container${used === 1 ? "" : "s"}: remove ${used === 1 ? "it" : "them"} first.`,
        "imageUsed",
        { label, count: used },
      );
    if (!reviewed)
      await ensure(t("act.removeImage.one", { label }), t("act.removeImage.yesOne", { label }));
    await orSay(t("act.not.remove", { target: label }), docker(["image", "rm", "--", ref]));
    return done(`Removed the image ${label}.`, t("act.removeImage.done", { label }));
  };

  /** @param {Args} [args] `all: true` removes every image no container uses, not only dangling ones. */
  const pruneImages = async (args = {}, reviewed = false) => {
    const all = args.all === true;
    const preview =
      !reviewed && deps.settings().confirm
        ? await previewImages(docker, all).catch(() => undefined)
        : undefined;
    if (!reviewed)
      await ensure(
        all ? t("act.pruneImages.all") : t("act.pruneImages.dangling"),
        t("act.removeThem"),
        preview,
      );
    const { stdout } = await docker(["image", "prune", "-f", ...(all ? ["-a"] : [])], {
      timeoutMs: 0,
    });
    return done(
      reclaimed(stdout, "No image was removed."),
      reclaimedSaid(stdout, "act.pruneImages.none"),
    );
  };

  /**
   * Start a new container from an image. From the keyboard, asks for a name and ports; agents pass
   * the whole spec (image, name, ports, env, volumes, restart, command).
   * @param {Args} [args]
   */
  const run = async (args = {}) => {
    /** @type {import("./refs.js").RunSpec} */
    let spec;
    if (args.image !== undefined)
      spec = /** @type {any} */ ({ ...args, image: String(args.image) });
    else {
      const { ref } = await image({}, t("act.run.which"));
      const name = await deps.pick(
        t("act.run.name", { ref }),
        [],
        true,
        t("act.run.namePlaceholder"),
      );
      if (name === undefined) throw deps.cancelled("Nothing was started.");
      const ports = await deps.pick(t("act.run.ports"), [], true, t("act.run.portsPlaceholder"));
      if (ports === undefined) throw deps.cancelled("Nothing was started.");
      spec = { image: ref, name: name.trim(), ports: listOf(ports) };
    }
    const argv = runArgs(spec);
    say(t("act.run.start", { image: spec.image }));
    const running = docker(argv, { timeoutMs: 0 });
    const { stdout } = await orSay(t("act.not.run", { target: spec.image }), running);
    const id = stdout.trim().split("\n").pop() ?? "";
    const started = spec.name || id.slice(0, 12);
    await done(
      `Started ${started} from ${spec.image}.`,
      t("act.run.done", { name: started, image: spec.image }),
    );
    return { id, name: spec.name || null };
  };

  const pause = lifecycle("pause", "Paused");
  const unpause = lifecycle("unpause", "Unpaused");

  return {
    start: lifecycle("start", "Started"),
    stop: lifecycle("stop", "Stopped"),
    restart: lifecycle("restart", "Restarted"),
    pause,
    unpause,
    togglePause,
    kill,
    remove,
    pull,
    removeImage,
    pruneImages,
    run,
    cancel: () => {
      deps.cancel();
      say(t("error.cancelled"));
    },
  };
}

/** docker's "Total reclaimed space: 1.2GB" as a sentence, or `none` when nothing went. */
export function reclaimed(/** @type {string} */ stdout, /** @type {string} */ none) {
  const space = /Total reclaimed space:\s*(\S+)/.exec(stdout)?.[1];
  if (!space || /^0(\.0+)?B$/.test(space)) return none;
  return `Freed ${space}.`;
}

/** The same sentence for the person: `none` is the id of the message said when nothing went. */
export function reclaimedSaid(/** @type {string} */ stdout, /** @type {string} */ none) {
  const space = /Total reclaimed space:\s*(\S+)/.exec(stdout)?.[1];
  if (!space || /^0(\.0+)?B$/.test(space)) return t(none);
  return t("act.freed", { space });
}
