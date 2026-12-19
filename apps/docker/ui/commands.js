// The app's commands (endue.docker.*, from the palette, keys, Eris and agents), the desk's buffer
// requests, and the actions the view's keys run, all on the controller. No DOM. The commands of the
// redesign (overview, query, sort, the pane, files, build) are in commands-more.js.

import { wireMore } from "./commands-more.js";
import { errorText, faulty } from "./errors.js";
import { hints, LISTS } from "./keys.js";
import { statsFor } from "./parse-engine.js";
import { containerTarget, projectName } from "./refs.js";
import { globalFlags } from "./run.js";
import { t } from "./words.js";

/**
 * @typedef {import("@endue-ai/app-sdk").AppCommands} AppCommands
 * @typedef {import("@endue-ai/app-sdk").AppBridge} AppBridge
 * @typedef {ReturnType<typeof import("./docker.js").createDocker>} App
 * @typedef {import("./docker.js").ListName} ListName
 * @typedef {Record<string, unknown>} Args
 * @typedef {import("@endue-ai/app-sdk").Invocation} Invocation
 */

const CONTEXT_DEFAULT = "@cli";
/** The names an older version's `view` took. */
const OPEN_ALIASES = /** @type {Record<string, ListName>} */ ({ system: "overview" });

/**
 * @param {{ commands: AppCommands, bridge: Pick<AppBridge, "call"> }} ctx
 * @param {App} app
 * @param {{ marked(): unknown[] }} view
 * @returns {Record<string, (...args: unknown[]) => unknown>} The actions the view's keys run.
 */
export function wireCommands({ commands, bridge }, app, view) {
  const { actions } = app;

  /** A list shown fresh; what it holds is the command's answer. */
  const list = async (/** @type {ListName} */ name) => (await app.showList(name)) ?? {};

  const containers = async (/** @type {Args} */ args) => {
    if (typeof args.all === "boolean") app.setAll(args.all);
    const model = await list("containers");
    const latest = app.stats.latest();
    return model.containers.map((/** @type {any} */ c) => ({
      ...c,
      stats: statsFor(latest, c.id) ?? null,
    }));
  };

  /** Open a terminal running a shell, or the command asked for, inside a running container. */
  const shell = async (/** @type {Args} */ args = {}, person = false) => {
    const { ref, name } = containerTarget(args, app.selection(), app.shown());
    const command = args.command === undefined ? [app.settings().shell] : args.command;
    if (
      !Array.isArray(command) ||
      command.length === 0 ||
      !command.every((p) => typeof p === "string" && p !== "" && !p.includes("\0"))
    )
      throw new Error("command is the program and its arguments, as a list of text.");
    try {
      return await commands.run("endue.terminal.run", {
        command: "docker",
        args: [...globalFlags(app.context()), "exec", "-it", "--", ref, ...command],
        title: `${name}: ${command[0]}`,
        ...(person && args.command === undefined ? { dockerShell: true } : {}),
      });
    } catch (error) {
      if (codeOf(error) === "unknown_command" || codeOf(error) === "permission_denied")
        throw faulty("Turn on the Terminal app to open a shell in a container.", "terminalOff");
      throw error;
    }
  };

  /** Open a Compose project's first file on the desk. */
  const openFile = async (/** @type {Args} */ args = {}) => {
    const item = app.selection();
    const name =
      args.project !== undefined
        ? projectName(args.project)
        : item?.kind === "project"
          ? item.name
          : undefined;
    if (name === undefined)
      throw faulty("Select a Compose project, or name one with project.", "selectProject");
    const model = app.model("compose") ?? (await app.load("compose"));
    const project = /** @type {{ name: string, files: string[] }[]} */ (model.projects).find(
      (p) => p.name === name,
    );
    const file = project?.files[0];
    if (!file)
      throw faulty(`Compose does not say where ${name}'s files are.`, "noComposeFile", { name });
    await commands.run("desk.files.open", { path: file });
    return file;
  };

  /** Talk to another context: the one named, or the one picked; "" is the CLI's current. */
  const switchContext = async (/** @type {Args} */ args = {}) => {
    let name = typeof args.name === "string" ? args.name : undefined;
    if (name === undefined) {
      const model = await app.system();
      const items = [
        {
          id: CONTEXT_DEFAULT,
          label: t("context.cli"),
          detail: t("context.cliDetail"),
        },
        ...model.contexts.map((/** @type {import("./parse-engine.js").Context} */ c) => ({
          id: c.name,
          label: c.name === app.context() ? t("context.inUse", { name: c.name }) : c.name,
          detail: [c.description, c.endpoint].filter(Boolean).join(" · "),
        })),
      ];
      const picked = await app.pick(t("context.pick"), items);
      if (picked === undefined || picked === "") return app.context();
      name = picked === CONTEXT_DEFAULT ? "" : picked;
    }
    const used = await app.useContext(name);
    app.say(used ? t("context.using", { name: used }) : t("context.usingCli"));
    return used;
  };

  /** Ask for words to filter the logs by; empty shows every line. */
  const filter = async () => {
    const text = await app.pick(t("logs.filterTitle"), [], true, t("logs.filterHint"));
    if (text !== undefined) app.setFilter(text);
  };

  /** Stop following while it follows; follow again from the tail otherwise. */
  const toggleFollow = () => {
    const { follow, running } = app.logs.model();
    return app.logs.setFollow(!(follow && running));
  };

  /**
   * Answer a command. A failure goes to the status line and ends the command with the same words,
   * which the desk shows in its own notice.
   * @param {string} name
   * @param {(args: Args, invocation?: Invocation) => unknown} handler
   */
  const answer = (name, handler) =>
    commands.on(name, async (args, invocation) => {
      try {
        return await handler(/** @type {Args} */ (args ?? {}), invocation);
      } catch (error) {
        if (!codeOf(error)) app.say(errorText(error));
        throw error;
      }
    });

  /** @param {(args: Args, reviewed?: boolean) => unknown} action */
  const reviewed =
    (action) =>
    (/** @type {Args} */ args, /** @type {Invocation | undefined} */ invocation = undefined) =>
      action(args, invocation?.approved === true);

  answer("endue.docker.view", () => {
    const { query, sort } = app.prefs.get(app.back());
    return {
      list: app.back(),
      view: app.current(),
      query,
      sort,
      selection: app.selection() ?? null,
      marks: view.marked().slice(0, 200),
      paneTab: app.pane.model()?.tab ?? null,
      context: app.context(),
    };
  });
  answer("endue.docker.open", async ({ view: name }) => {
    const wanted = typeof name === "string" ? (OPEN_ALIASES[name] ?? name) : undefined;
    const target =
      wanted && /** @type {readonly string[]} */ (LISTS).includes(wanted)
        ? /** @type {ListName} */ (wanted)
        : app.back();
    await app.showList(target);
    return target;
  });
  answer("endue.docker.refresh", () => app.refresh());
  answer("endue.docker.containers", containers);
  answer("endue.docker.compose", async () => (await list("compose")).projects);
  answer("endue.docker.images", async () => (await list("images")).images);
  answer("endue.docker.volumes", async () => (await list("volumes")).volumes);
  answer("endue.docker.networks", async () => (await list("networks")).networks);
  answer("endue.docker.system", async () => {
    void app.showList("overview").catch(() => {});
    return app.system();
  });
  answer("endue.docker.start", actions.start);
  answer("endue.docker.stop", actions.stop);
  answer("endue.docker.restart", actions.restart);
  answer("endue.docker.pause", actions.pause);
  answer("endue.docker.unpause", actions.unpause);
  answer("endue.docker.kill", reviewed(actions.kill));
  answer("endue.docker.remove", reviewed(actions.remove));
  answer("endue.docker.logs", app.openLogs);
  answer("endue.docker.tail", app.tail);
  answer("endue.docker.inspect", (args) => app.inspect(args));
  answer("endue.docker.stats", async () => [...(await app.sample()).values()]);
  answer("endue.docker.shell", (args, invocation) => shell(args, invocation?.caller === "desk"));
  answer("endue.docker.run", actions.run);
  answer("endue.docker.pull", actions.pull);
  answer("endue.docker.remove-image", reviewed(actions.removeImage));
  answer("endue.docker.prune-images", reviewed(actions.pruneImages));
  answer("endue.docker.remove-volume", reviewed(actions.removeVolume));
  answer("endue.docker.prune-volumes", reviewed(actions.pruneVolumes));
  answer("endue.docker.remove-network", reviewed(actions.removeNetwork));
  answer("endue.docker.prune-networks", reviewed(actions.pruneNetworks));
  answer("endue.docker.up", actions.up);
  answer("endue.docker.down", reviewed(actions.down));
  answer("endue.docker.compose-start", actions.composeStart);
  answer("endue.docker.compose-stop", actions.composeStop);
  answer("endue.docker.compose-restart", actions.composeRestart);
  answer("endue.docker.compose-pull", actions.composePull);
  answer("endue.docker.open-file", openFile);
  answer("endue.docker.prune", reviewed(actions.pruneSystem));
  answer("endue.docker.context", switchContext);
  answer("endue.docker.cancel", () => actions.cancel());
  const more = wireMore({ bridge }, app, answer);

  // The desk shows one of this app's buffers, or tells it one was closed (already decided).
  commands.on("desk.buffers.show", (args) => {
    const key = app.viewOf(args);
    void app.guard(() => (key ? app.reveal(key) : app.showList(app.back())))();
  });
  commands.on("desk.buffers.closed", (args) => {
    const key = app.viewOf(args);
    if (!key) return;
    const showing = app.current() === key;
    app.forget(key);
    if (showing) void app.guard(app.showList)(app.back());
  });

  /** Docker Studio, the graphical client of the same engine, opened as the launcher opens it. */
  const openStudio = async () => {
    try {
      await commands.run("desk.apps.open", { app: "endue.docker-studio" });
    } catch (error) {
      const reason = reasonOf(error);
      throw faulty(`Could not open Docker Studio: ${reason}`, "studioDidNotOpen", { reason });
    }
  };

  const g = app.guard;
  /** @type {Record<string, (...args: unknown[]) => unknown>} */
  const keys = {
    ...Object.fromEntries(Object.entries(actions).map(([name, fn]) => [name, g(fn)])),
    ...Object.fromEntries(LISTS.map((name) => [name, g(() => app.showList(name))])),
    refresh: g(() => app.refresh()),
    toggleAll: g(() => app.toggleAll()),
    logs: g(() => app.openLogs()),
    inspect: g(() => app.inspect()),
    shell: g(() => shell({}, true)),
    openFile: g(() => openFile()),
    switchContext: g(() => switchContext()),
    toggleFollow: g(toggleFollow),
    toggleTimestamps: () => app.toggleTimestamps(),
    filter: g(filter),
    clearLogs: () => app.logs.clear(),
    back: g(() => app.closePane()),
    help: () => app.say(hints(app.current())),
    openStudio: g(openStudio),
    ...more,
  };
  return keys;
}

/** What the desk said of a failed command, without its id and code in front. */
const reasonOf = (/** @type {unknown} */ error) =>
  String(/** @type {{ message?: string }} */ (error)?.message ?? error).replace(
    /^[\w.-]+: [\w-]+: /,
    "",
  );

/** The bridge or command code an error carries, if any. */
const codeOf = (/** @type {unknown} */ error) => /** @type {{ code?: string }} */ (error)?.code;
