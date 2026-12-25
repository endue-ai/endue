// The Database app without its DOM: the connections, the explorer, the consoles (as many per
// connection as the person opens; console-files.js binds .sql files), table, DDL and feature panels
// as desk buffers, the commands (commands.js, feature-host.js, agents': each call watched for who
// makes it, features/audit/) and the desk's requests. It talks only to ctx.bridge, ctx.commands,
// ctx.state and a view, so the SDK's test host runs it; the view's actions come back here by name.

import { builtinActions } from "./actions.js";
import { createAgentCommands } from "./agent.js";
import { answerer, guarded } from "./answer.js";
import { createAsk } from "./ask.js";
import { createCatalog } from "./catalog.js";
import { createClients, runsOn } from "./clients.js";
import { registerCommands } from "./commands.js";
import { loadConnections, newId, normalize, saveConnections } from "./connections.js";
import { createConsoleFiles } from "./console-files.js";
import { formatText } from "./console-run.js";
import { createConsoles } from "./consoles.js";
import { createConsoleCopies } from "./copy/console.js";
import { ownDatabase } from "./databases.js";
import { createDrags } from "./dnd.js";
import { createDropped } from "./dropped.js";
import { createExecutor } from "./execute.js";
import { createExplorer } from "./explorer.js";
import { panelsOf, registerFeatures } from "./feature-host.js";
import { createAgents } from "./features/audit/agents.js";
import { createCompletion } from "./features/completion/controller.js";
import * as features from "./features/index.js";
import { addHistory } from "./history.js";
import { importerFor } from "./import-copy/open.js";
import { createKeychain } from "./keychain.js";
import { createDatabasesManager } from "./manage-databases.js";
import { answerRequests } from "./requests.js";
import { createRunner } from "./run.js";
import { bridgeStore } from "./schema-cache/store.js";
import { createAppSessions } from "./session/app.js";
import { DEFAULTS } from "./settings.js";
import { effectsOf, followSettings } from "./settings-follow.js";
import { createSurfaceState } from "./surface-state.js";
import { summaryOf } from "./tabs.js";
import { createTools } from "./tools.js";

/**
 * @typedef {import("@endue-ai/app-sdk").AppContext} AppContext
 * @typedef {import("./engines/common.js").Connection} Connection
 * @typedef {import("./explorer.js").Node} Node
 * @typedef {import("./consoles.js").ConsoleView & import("./manage.js").Deps["view"] & import("./copy/console.js").View & {
 *   explorer(rows: Node[]): void,
 *   busy(running: number): void,
 *   reading?(reads: number): void,
 *   insert(text: string): void,
 *   copy(text: string, html?: string): Promise<boolean>,
 *   preview(sql: string): void,
 *   importer(model: import("./importer.js").ImportModel | null): void,
 *   nodeAt(target: unknown): Node | undefined,
 *   focus(where: "explorer" | "editor" | "grid"): void,
 *   selection(): { tab: number, rows?: number[], columns?: number[], sorted?: (string | null)[][], row?(i: number): (string | null)[] | undefined, visible?: number[] } | undefined,
 *   grid?(op: string, args?: Record<string, unknown>): unknown,
 *   cell(): ReturnType<ReturnType<typeof import("./view-grid.js").createGrid>["cursorCell"]>,
 *   dialog?(type: string, model: unknown): Promise<unknown>,
 * }} View
 */

/**
 * @param {Pick<AppContext, "bridge" | "commands" | "state"> & Partial<Pick<AppContext, "settings">>} ctx
 * @param {View} view
 * @param {{
 *   cancelled?(message: string): Error,
 *   platform?: import("./clients.js").Platform,
 *   runner?: ReturnType<typeof createRunner>,
 *   output(onBusy: (reads: number) => void): import("./output-client.js").OutputReader,
 *   untilRead: typeof import("@endue-ai/app-sdk").untilRead,
 *   features?: import("./feature-host.js").Feature[],
 *   random?(): number,
 *   plans?: import("./explain/reader.js").PlanReader,
 *   startWorker?: import("./explain/reader.js").StartWorker,
 * }} options `cancelled` makes the error a cancelled command answers with (the SDK's CommandFailed);
 *   `output` makes the result reader, which reads each run's output in a worker (main.js, #38);
 *   `untilRead` is the SDK's; `features` are features/index.js's unless given; `plans` reads big
 *   plans in a worker; `startWorker` starts a feature's worker (none: a feature reads in place).
 */
export function createDatabase({ bridge, commands: raw, state, settings: source }, view, options) {
  const { commands: waiting, read } = options.untilRead(raw);
  const commands = createAgents(bridge, () => featureDeps).gate.watch(waiting);
  let settings = DEFAULTS;
  const cancelled =
    options.cancelled ?? ((message) => Object.assign(new Error(message), { code: "cancelled" }));
  let running = 0;
  let reading = 0;
  let sessions = 0;
  const busy = () => view.busy(running + reading + sessions);
  const runner =
    options.runner ??
    createRunner(bridge, {
      onBusy: (count) => {
        running = count;
        busy();
      },
      ...runsOn(options.platform ?? "mac", () => settings.path),
    });
  const output = options.output((reads) => {
    reading = reads;
    busy();
    view.reading?.(reads);
  });
  // PostgreSQL's runs on the core's sessions (ADR 0281, 0320); a password command runs (ADR 0354).
  const held = createAppSessions({
    bridge,
    runner,
    confirm: (title, reasons, act) => confirm(title, reasons, act),
    view,
    consoles: () => consoles,
    connection: (id) => manager.get(id),
    settings: () => settings,
    onBusy: (count) => {
      sessions = count;
      busy();
    },
    kept: (conn) => manager.passwords.ref(conn), // the keychain's password signs in (ADR 0311)
    askPassphrase: (conn, why) => manager.passwords.ask(conn, why, true), // ADR 0331
  });
  const cancel = () => {
    catalog.cancel();
    runner.cancel();
    held.pg.cancel(held.scope());
    output.cancel();
  };
  const clients = createClients(runner, () => settings, options.platform ?? "mac");
  const { pick, confirm } = createAsk(commands);
  const list = options.features ?? Object.values(features);

  const changed = () => view.explorer(explorer.rows());
  const keychain = createKeychain(bridge, () => changed());
  const manager = createDatabasesManager({
    bridge,
    view,
    pick,
    confirm,
    execute: (conn, sql, opts) => execute(conn, sql, opts),
    keychain,
    forget: async (connection) => {
      await catalog.drop(connection);
      explorer.reread(connection);
      await consoles.drop(connection);
    },
    renamed: (conn) => consoles.renamed(conn),
    changed: () => changed(),
    sessions: held.connections,
    reviewConnection: held.reviewConnection,
    cancelled,
    ...(options.random ? { random: options.random } : {}),
  });
  const executor = createExecutor({
    runner,
    output,
    clients,
    sessions: held.pg,
    settings: () => settings,
    confirm,
    passwords: manager.passwords,
    cancelled,
    copies: createConsoleCopies(bridge, view),
    ...(options.random ? { random: options.random } : {}),
  });
  // The schema cache (ADR 0285) is kept in the app's store; what it read is drawn again.
  const catalog = createCatalog(executor.execute, () => settings.systemSchemas, {
    store: bridgeStore(bridge),
    changed: (connection, status) => (status ? changed() : explorer.reread(connection)),
  });
  /** A run of the person's, an agent's or a feature's: a DDL statement in it refreshes the catalog. */
  const execute = /** @type {import("./catalog.js").Execute} */ (
    async (conn, sql, opts) => {
      const done = await executor.execute(conn, sql, opts);
      if (!opts?.catalog) catalog.ran(done);
      return done;
    }
  );
  const explorer = createExplorer(catalog, () => manager.list(), changed, keychain.has);
  const consoles = createConsoles({
    commands,
    bridge,
    connection: (id) => manager.get(id),
    execute,
    catalog,
    settings: () => settings,
    remember: (conn, execution, target) => {
      if (!settings.history) return;
      const entries = execution.result.statements
        .filter((s) => s.ran)
        .map((s) => ({
          at: new Date(execution.at).toISOString(),
          sql: execution.statements[s.index]?.text ?? "",
          ms: execution.result.ms,
          ok: !s.error,
          summary: summaryOf(execution, s.index),
          ...(target.consoleId ? { console: target.consoleId } : {}),
          ...(conn.engine === "postgresql" ? { database: ownDatabase(conn) } : {}),
        }));
      void addHistory(bridge, conn.id, entries, settings.historyMax);
    },
    confirm,
    ask: (title, placeholder) => pick(title, [], true, placeholder),
    flavor: async (conn) => (await clients.get(conn.engine)).flavor,
    cancelled,
    view,
    changed: () => save(),
    panels: panelsOf(list),
    choose: (title) => manager.choose(undefined, title),
    fileEdited: (target) => files.edited(target),
    bound: async (target, conn) => {
      if (target.file) await files.remember(target.file.path, conn.id);
    },
    ...(options.random ? { random: options.random } : {}),
    ...(options.plans ? { readPlan: options.plans.read } : {}),
    sessions: held.pg,
  });
  const files = createConsoleFiles({
    bridge,
    commands,
    manager,
    consoles,
    view,
    // Format on save: by the format of the file's connection; on none yet, as typed.
    format: async (target) => {
      const conn = settings.formatOnSave ? manager.get(target.connection) : undefined;
      if (!conn) return undefined;
      const laid = await formatText(target.text, conn.engine, settings);
      if (laid.left > 0 && consoles.current() === target) view.say(laid.note);
      return laid;
    },
  });
  const tools = createTools({
    bridge,
    commands,
    view,
    pick,
    confirm,
    manager,
    consoles,
    catalog,
    explorer,
    clients,
    settings: () => settings,
    reload: () => follower.reload(),
  });

  /** What comes back after a restart: the connection on screen, the explorer, the consoles the
   * app opened, the kept panels, and the consoles' sessions for a frame that wakes. */
  const keep = createSurfaceState(state);
  const save = () =>
    keep(
      { current: consoles.current()?.connection ?? null, expanded: explorer.opened() },
      { consoles: consoles.keptConsoles(), panels: consoles.kept(), sessions: held.pg.kept() },
    );

  /** A file the desk opens, in the buffer given: a .sql file's console, or a SQLite file's
   * connection (added the first time). */
  const visit = async (/** @type {string} */ buffer, /** @type {string} */ path) => {
    if (/\.sql$/iu.test(path)) {
      await files.visit(buffer, path);
      return;
    }
    let conn = manager.list().find((c) => c.engine === "sqlite" && c.file === path);
    if (!conn) {
      conn = normalize({ engine: "sqlite", file: path, id: newId(options.random) }, manager.list());
      const next = [...manager.list(), conn];
      manager.replace(next); // before it is kept: a file opened meanwhile adds to this list
      await saveConnections(bridge, next).catch((error) => {
        manager.replace(manager.list().filter((c) => c !== conn));
        throw error;
      });
    }
    await consoles.open(conn, null, buffer);
  };

  const importer = importerFor(
    { manager, catalog, execute, consoles, view, bridge, confirm, held },
    () => settings,
    options.startWorker,
  );
  const dropped = createDropped({ bridge, manager, consoles, files, importer, view, visit });

  const answer = answerer(commands, view);
  registerCommands({
    bridge,
    answer,
    view,
    manager,
    consoles,
    explorer,
    tools,
    execute,
    cancel,
    pick,
  });
  answerRequests({ commands, consoles, visit, files });
  createAgentCommands({
    bridge,
    commands,
    connections: () => manager.list(),
    find: manager.get,
    catalog,
    execute,
    consoles,
    view,
  });

  const guard = guarded(view);
  /** @type {Set<(next: import("./settings.js").Settings) => void>} */
  const followers = new Set();
  const effects = effectsOf({
    clients,
    catalog,
    explorer,
    connections: () => manager.list(),
    redraw: () => changed(),
    features: followers,
  });
  const follower = followSettings({
    bridge,
    ...(source ? { source } : {}),
    say: (text) => view.say(text),
    apply: (next, changed) => {
      settings = next;
      effects(next, changed);
    },
  });
  /** @type {import("./feature-host.js").Deps} */
  const featureDeps = {
    bridge,
    commands,
    view,
    manager,
    consoles,
    catalog,
    explorer,
    tools,
    execute,
    runner,
    clients,
    ...(options.startWorker ? { startWorker: options.startWorker } : {}),
    settings: () => settings,
    onSettings: (listener) => {
      followers.add(listener);
      return () => void followers.delete(listener);
    },
    pick,
    confirm,
    say: (text) => view.say(text),
    guard,
    cancelled,
    dialog: (type, model) => (view.dialog ? view.dialog(type, model) : Promise.resolve(undefined)),
    drop: dropped,
  };
  const builtins = {
    ...builtinActions({
      guard,
      view,
      manager,
      consoles,
      explorer,
      tools,
      importer,
      dropped,
      complete: createCompletion(featureDeps).complete,
      cancel,
    }),
    ...createDrags({
      current: () => consoles.current(),
      connection: (id) => manager.get(id),
      selection: () => view.selection(),
    }),
  };
  const taken = new Set(Object.keys(builtins));
  const featureActions = registerFeatures(list, featureDeps, { answer, taken });

  /** Draw the explorer and the buffer on screen again, as a change of language asks for. */
  const redraw = () => {
    changed();
    consoles.render();
  };
  const loaded = read(async () => {
    settings = await follower.start();
    manager.replace(await loadConnections(bridge));
    await keychain.load();
  });
  const ready = (async () => {
    const saved = /** @type {import("./surface-state.js").Kept | undefined} */ (state.get());
    await loaded;
    explorer.restore(saved?.expanded ?? []);
    redraw();
    // The consoles kept; from an older version, which kept none, the console of the one on screen.
    const back = await guard(() => consoles.restoreConsoles(saved?.consoles))();
    const conn = saved?.current ? manager.get(saved.current) : undefined;
    if (!back && conn) await guard(() => consoles.open(conn))();
    await guard(() => consoles.restore(saved?.panels))();
    // A frame that wakes (ADR 0134): its consoles' sessions are theirs again, any other closed.
    if (saved) await guard(() => held.adopt(saved.sessions))();
  })();
  return Object.assign({ ready, redraw, ...builtins }, featureActions);
}
