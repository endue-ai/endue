// The Docker app without its DOM: the engine it talks to (context, versions, what is wrong), the
// lists and which one is on screen (shelf.js), the detail pane beside them (pane.js, docker-pane.js)
// as desk buffers, each list's query and sort, and the live updates (live.js, follow.js, stats.js)
// that keep it all current, or, while the engine does not answer, the wait for it (reach.js).
// commands.js answers the app's commands on top. It talks only to ctx.bridge, ctx.commands,
// ctx.state and a view, so the SDK's test host runs it with a recording view and a scripted docker.

import { createActions } from "./actions.js";
import { createMoreActions } from "./actions-more.js";
import { createOps } from "./actions-ops.js";
import { createDesk, guarded } from "./desk.js";
import { createPaneControl } from "./docker-pane.js";
import { createEngine } from "./engine.js";
import { errorText, failed } from "./errors.js";
import { createFollow } from "./follow.js";
import { hints, listNamed } from "./keys.js";
import { createLoaders } from "./lists.js";
import { createLive } from "./live.js";
import { createLogs } from "./logs.js";
import { createPane } from "./pane.js";
import { createPrefs, QUERIED } from "./prefs.js";
import { ALWAYS_SHOWN } from "./reach.js";
import { contextName } from "./refs.js";
import { createRest } from "./rest.js";
import { createRunner } from "./run.js";
import { DEFAULTS, loadSettings } from "./settings.js";
import { createShelf } from "./shelf.js";
import { createUse } from "./stats.js";
import { SYSTEM_CLOCK } from "./watch.js";
import { useMessages } from "./words.js";

/**
 * @typedef {import("@endue-ai/app-sdk").AppContext} AppContext
 * @typedef {import("./keys.js").ViewName} ViewName
 * @typedef {import("./view-types.js").ListName} ListName
 * @typedef {import("./view-types.js").View} View
 * @typedef {import("./view-types.js").StatsRead} StatsRead
 * @typedef {import("./view-types.js").LogsView} LogsView
 * @typedef {import("@endue-ai/ui").Status} Status
 * @typedef {import("./engine.js").Header} Header
 * @typedef {import("./logs.js").LogTarget} LogTarget
 * @typedef {import("./logs.js").LogModel} LogModel
 * @typedef {import("./query.js").Prefs} Prefs
 * @typedef {import("./watch.js").Clock} Clock
 * @typedef {{ view?: ViewName, back?: string, all?: boolean, logs?: LogTarget | null,
 *   detail?: string | null, prefs?: unknown, streams?: string[] }} Saved
 * @typedef {{ clock?: Clock, flushMs?: number, page?: import("./reach.js").Page,
 *   cancelled?(message: string): Error }} Options
 */

const CONTEXT_KEY = "context";
/** The lists that show containers. */
const SHOWS_CONTAINERS = new Set(["overview", "containers", "compose"]);
const inPane = (/** @type {ViewName} */ name) => name === "inspect" || name === "logs";

/**
 * @param {Pick<AppContext, "bridge" | "commands" | "state" | "surface" | "messages">} ctx
 * @param {View} view
 * @param {Options} [options] `cancelled` makes the error a cancelled command answers with;
 *   `page` says whether the page can be seen (what streams, and the wait for an engine, rest if not).
 */
export function createDocker({ bridge, commands, state, surface, messages }, view, options = {}) {
  useMessages(messages);
  const { clock = SYSTEM_CLOCK, page = ALWAYS_SHOWN } = options;
  let settings = DEFAULTS;
  let context = "";
  const runner = createRunner(bridge, {
    onBusy: (running) => view.busy(running),
    context: () => context,
    path: () => settings.path,
    onStreams: () =>
      state.set({ .../** @type {Saved} */ (state.get()), streams: runner.streams() }),
  });
  /** @type {ViewName} */
  let current = "overview";
  /** The list on screen, beside the pane; `q` comes back to it. @type {ListName} */
  let back = "overview";
  let all = true;
  const prefs = createPrefs();
  let timestamps = false;
  let filter = "";
  const { pick, buffer, buffers, viewOf } = createDesk(commands);

  const engine = createEngine({
    runner,
    view,
    context: () => context,
    live: () => watch.watching(),
    // A read worked while the app waited for the engine: ask now rather than in a minute.
    back: () => watch.now(),
  });

  const say = (/** @type {Status} */ said) => view.say(said);
  /** Say a failure; what the person stopped is a plain sentence. */
  const fail = (/** @type {unknown} */ error) => {
    const text = errorText(error);
    // What is wrong with the engine is said in the header, with Try again: the status line would
    // say it twice and squeeze the keys' hints.
    if (text !== "" && text === engine.problem()) return;
    say(/** @type {{ cancelled?: boolean }} */ (error)?.cancelled ? text : failed(error));
  };

  /** Run docker; a failure that says the engine is unreachable goes to the header too. */
  const docker = async (
    /** @type {string[]} */ args,
    /** @type {import("./run.js").RunOptions} */ runOptions = {},
  ) => {
    try {
      return await runner.run(args, runOptions);
    } catch (error) {
      engine.failed(error);
      throw error;
    }
  };

  const loaders = createLoaders(docker);
  const { history, read, stream } = createUse({
    runner,
    clock,
    interval: () => settings.statsInterval,
    show: (next) => view.stats(next),
  });
  const pane = createPane({
    docker,
    view,
    settings: () => settings,
    clock,
    changed: () => wantStats(),
  });
  /** Stream resource use while containers are on screen, in sight, and the engine answers. */
  const wantStats = () =>
    stream.want(
      settings.statsInterval > 0 &&
        engine.up() &&
        !page.hidden() &&
        (SHOWS_CONTAINERS.has(back) || pane.kind() === "container"),
    );
  const shelf = createShelf({
    loaders,
    view,
    engine,
    stats: () => history.latest(),
    context: () => context,
    all: () => all,
  });
  const { models, load } = shelf;

  const watch = createFollow({
    runner,
    clock,
    engine,
    page,
    notify: (alert) =>
      void bridge
        .call("ui.notify", { ...alert, scope: { permission: "ui:notify" } })
        .catch(() => {}),
    mode: () => settings.notify,
    onEvent: (event) => live.invalidate(event.type, event.id),
    reread: () => void guard(refresh)(),
    changed: () => wantStats(),
  });

  const drawLogs = (/** @type {LogModel} */ model) => view.logs({ ...model, timestamps, filter });
  const logs = createLogs({
    runner,
    limits: () => ({ tail: settings.logTail, max: settings.logMax }),
    onChange: drawLogs,
    ...(options.flushMs !== undefined ? { flushMs: options.flushMs } : {}),
  });

  const save = () =>
    state.set({
      view: current,
      back,
      all,
      logs: logs.model().target,
      detail: control.detail()?.id ?? null,
      prefs: prefs.saved(),
      streams: runner.streams(),
    });

  const show = (/** @type {ViewName} */ name) => {
    current = name;
    back = listNamed(name) ?? back;
    view.show(name, hints(name));
    view.focus();
    save();
    wantStats();
  };

  /** Show a list, read fresh. */
  const showList = async (/** @type {ListName} */ name) => {
    show(name);
    return load(name);
  };

  const control = createPaneControl({
    pane,
    view,
    logs,
    docker,
    settings: () => settings,
    buffer,
    show,
    showList,
    save,
    say,
    current: () => current,
    back: () => back,
    resetFilter: () => {
      filter = "";
    },
  });
  const { selection } = control;

  const live = createLive({
    clock,
    shown: () => back,
    load,
    forget: (name) => delete models[name],
    detailId: () => pane.containerId(),
    reloadDetail: control.reloadDetail,
    failed: fail,
    hidden: page.hidden,
  });
  createRest({ page, clock, surface, logs, live, watch, stream, engine, wantStats });

  /** Refresh what is on screen: the list and what the pane shows (logs from their tail again). */
  const refresh = async () => {
    // Try again after the engine was not there: ask who it is before reading what it holds, and
    // read nothing while it does not answer (the header says so).
    if (!engine.up()) {
      if (!(await engine.probe())) return watch.away();
      watch.start();
    }
    const model = pane.model();
    if (current === "logs") {
      const { target, follow } = logs.model();
      if (target) await logs.open(target, { follow });
      return;
    }
    if (inPane(current) && model?.kind === "image" && model.image)
      await pane.image({ image: model.image.ref }, undefined, model.tab);
    else if (inPane(current) && model?.kind === "container") {
      await control.reloadDetail();
      const files = pane.model()?.files;
      if (pane.model()?.tab === "files" && files) await pane.listFiles(files.path);
    }
    if (pane.model() || !inPane(current)) await load(back);
  };

  const cancelled =
    options.cancelled ?? ((message) => Object.assign(new Error(message), { code: "cancelled" }));
  /** @type {import("./actions.js").Deps} */
  const deps = {
    docker,
    cancel: () => runner.cancel(),
    settings: () => settings,
    selection,
    marked: () => (inPane(current) ? [] : view.marked()),
    setMarks: (items) => view.setMarks(items),
    track: (title, tracker) => pane.track(title, tracker),
    refresh,
    say,
    pick,
    expect: (id) => watch.expect(id),
    cancelled,
  };
  const actions = {
    ...createActions(deps),
    ...createMoreActions(deps, {
      project: (name) => models.compose?.projects.find((/** @type {any} */ p) => p.name === name),
    }),
    ...createOps(deps, pane),
  };

  /** Use another context for every call, or the CLI's own with "". Kept in the app's store. */
  const useContext = async (/** @type {string} */ name) => {
    context = name === "" ? "" : contextName(name);
    await bridge.call("store.set", { key: CONTEXT_KEY, value: context }).catch(() => {});
    shelf.clear();
    history.clear();
    await Promise.all([watch.stop(), stream.stop()]);
    if (await engine.probe()) watch.start();
    else watch.away();
    wantStats();
    await load(back).catch(() => {});
    return context;
  };

  /** The view's single keys: a failure is said, never thrown at the DOM. */
  const guard = guarded(fail);

  // The desk's language is another: what the header and the view say is worded again.
  messages?.onChange?.(() => {
    engine.header();
    view.relabel();
  });

  const ready = (async () => {
    await messages?.ready;
    view.relabel();
    // Read what a reload handed back before show() saves the state anew.
    const saved = /** @type {Saved | undefined} */ (state.get());
    void runner.end(saved?.streams ?? []);
    settings = await loadSettings(bridge);
    all = saved?.all ?? settings.showAll;
    timestamps = settings.timestamps;
    prefs.restore(saved?.prefs);
    for (const name of QUERIED) view.prefs(name, prefs.get(name));
    const kept = await bridge.call("store.get", { key: CONTEXT_KEY }).catch(() => ({}));
    context = typeof kept.value === "string" ? kept.value : settings.context;
    const reachable = await engine.probe();
    if (reachable) watch.start();
    else watch.away();
    back = listNamed(saved?.back ?? "") ?? "overview";
    const target = saved?.logs;
    if (saved?.view === "logs" && target) await guard(control.restoreLogs)(target);
    else if (saved?.view === "inspect" && saved.detail) {
      await guard(control.inspect)({ container: saved.detail });
    } else {
      show(back);
      if (reachable) await guard(load)(back);
      else if (back === "overview") shelf.draw("overview", shelf.overviewOf({}));
    }
  })();

  return {
    ready,
    actions,
    guard,
    say,
    fail,
    show,
    showList,
    load,
    refresh,
    ...control,
    pane,
    prefs,
    useContext,
    pick,
    logs,
    viewOf,
    /** The focus moved between the list and the pane (a click, Tab): the keys follow it. */
    focused: (/** @type {"list" | "pane"} */ where) => {
      const model = pane.model();
      current = where === "list" || !model ? back : model.tab === "logs" ? "logs" : "inspect";
      save();
    },
    /** Close the pane and come back to the list. */
    closePane: () => {
      pane.close();
      show(back);
    },
    current: () => current,
    back: () => back,
    settings: () => settings,
    context: () => context,
    model: (/** @type {ListName} */ name) => models[name],
    stats: read,
    stop: () => Promise.all([live.stop(), watch.stop(), logs.stop(), stream.stop()]),
    sample: () => loaders.stats(),
    system: () => loaders.system(context),
    setAll: (/** @type {boolean} */ value) => {
      all = value;
      save();
    },
    toggleAll: () => {
      all = !all;
      save();
      return load("containers");
    },
    toggleTimestamps: () => {
      timestamps = !timestamps;
      drawLogs(logs.model());
    },
    setFilter: (/** @type {string} */ text) => {
      filter = text.trim();
      drawLogs(logs.model());
    },
    /** Set a list's query or sort, tell the view and keep it. */
    setPrefs: (/** @type {string} */ name, /** @type {Prefs} */ value) => {
      view.prefs(name, value);
      save();
      return value;
    },
    forget: (/** @type {"logs" | "inspect"} */ key) => {
      buffers.delete(key);
      control.forget(key);
      save();
    },
  };
}
