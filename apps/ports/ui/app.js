// The app without its page: what the last sample said, what the person narrowed it to, and when the
// next one is taken.
import { PROGRAMS, readersFor } from "@endue-ai/owners/index.js";
import { answerOf, commandsOf } from "./commands.js";
import { leftOf, narrowLeft } from "./left.js";
import { createLook } from "./look.js";
import { matching, rowsOf } from "./model.js";
import { createRunner, Trouble } from "./run.js";
import { createSampler } from "./sampler.js";
import { createSources } from "./sources.js";
import { stopCommandOf } from "./stop-command.js";
import { createStops } from "./stops.js";
import { createSweep } from "./sweep.js";
import { problemText } from "./trouble.js";
import { createWaits } from "./waits.js";
import { createWatching } from "./watching.js";

/** The seconds between two samples, unless `endue.ports.interval` says otherwise. */
const PACE = 2;
/** The seconds terminate has before Force stop is offered, unless `endue.ports.grace` says otherwise. */
const GRACE = 5;
/** How long after a sample that failed the next is taken. */
const AGAIN_MS = 30_000;

/** @typedef {import("./model.js").Row} Row */
/** @typedef {import("./trouble.js").Problem} Problem */
/** What changed: a sample came, the filters did, the detail did, or the text field wants the keys. */
/** @typedef {"sample" | "filters" | "detail" | "find" | "stop" | "sweep" | "watches"} Change */

/**
 * @param {any} ctx the SDK's context
 * @param {{ clock: import("./sampler.js").Clock, page: import("./sampler.js").Page,
 *   platform: string | undefined, say: ReturnType<typeof import("./words.js").createWords>,
 *   show?: () => void }} host `show` brings the window in front
 */
export function createPorts(ctx, { clock, page, platform, say, show = () => {} }) {
  const state = {
    /** @type {import("./look.js").Sample | null} */
    sample: null,
    /** Every listener. @type {Row[]} */
    rows: [],
    /** Those the filters let through. @type {Row[]} */
    shown: [],
    /** The ids that were not in the sample before. @type {Set<string>} */
    arrived: new Set(),
    /** @type {import("./model.js").Filters} */
    filters: {},
    /** The row the detail shows. @type {string | null} */
    selected: null,
    /** @type {Problem | null} */
    problem: null,
    /** The sources left out. @type {string[]} */
    off: [],
    /** Those left out because their official app is missing. @type {Array<{ name: string, app: string, label: string }>} */
    missing: [],
    /** The install the person asked for that did not go through. @type {{ id: string, app: string, error: unknown } | null} */
    uninstalled: null,
  };
  /** @type {Set<(change: Change) => void>} */
  const heard = new Set();
  const tell = (/** @type {Change} */ change) => {
    for (const hear of heard) hear(change);
  };
  const log = (/** @type {string} */ level, /** @type {string} */ message, fields = {}) =>
    void Promise.resolve(ctx.log.write(level, message, fields)).catch(() => {});

  let seconds = PACE;
  let grace = GRACE;
  const sources = createSources({
    ask: (id) => ctx.commands.run(id),
    need: (app) => ctx.commands.run("desk.apps.need", { app }),
    clock,
    log,
  });
  const runner = createRunner({ bridge: ctx.bridge, clock });
  const look = createLook({ run: runner.run, sources, clock, platform });
  if (!look) state.problem = { kind: "unsupported", program: "" };

  const pace = () => (state.problem ? AGAIN_MS : seconds * 1000);
  const watching = createWatching({
    ...{ ctx, clock, platform, say, show, log },
    narrow: (filters) => ports.narrow(filters),
    tell: () => tell("watches"),
    plan: () => sampler.plan(),
  });
  const sampler = createSampler({
    ...{ clock, page, pace },
    watching: () => watching.watches.on(),
    away: () => (state.problem ? AGAIN_MS : watching.away()),
    wanted: () => state.problem === null || state.problem.kind === "failed",
    async take(signal) {
      const taken = await look?.(signal).catch((error) => ({ error }));
      if (signal.aborted || !taken) return false;
      if ("error" in taken) fail(taken.error);
      else accept(taken);
      return true;
    },
  });

  /** @param {import("./look.js").Sample} sample */
  function accept(sample) {
    const before = state.sample && new Map(state.rows.map((row) => [row.id, row]));
    const rows = rowsOf(sample.answer, /** @type {"macos"} */ (platform));
    const now = new Set(rows.map(({ id }) => id));
    const came = before ? rows.filter(({ id }) => !before.has(id)) : [];
    for (const row of came) log("info", `port ${row.port} opened`, noted(row));
    for (const [id, row] of before ?? [])
      if (!now.has(id)) log("info", `port ${row.port} closed`, noted(row));
    Object.assign(state, {
      sample,
      rows,
      problem: null,
      off: sources.off(),
      missing: sources.missing(),
    });
    state.arrived = new Set(came.map(({ id }) => id));
    if (state.selected !== null && !now.has(state.selected)) state.selected = null;
    state.shown = matching(rows, state.filters, say);
    tell("sample");
    watching.hear(sample, rows);
  }

  function fail(/** @type {unknown} */ error) {
    state.problem =
      error instanceof Trouble
        ? { kind: error.kind, program: error.program, error: error.cause, log: error.log }
        : { kind: "failed", program: "", error };
    log("error", "could not look", { why: String(error) });
    tell("sample");
  }

  const stops = createStops({
    ...{ clock, run: runner.run, platform, state, log, show, t: say.t, list: say.list },
    grace: () => grace,
    invoke: (id, args) => ctx.commands.run(id, args),
    store: ctx.state,
    tell: () => tell("stop"),
    /** Samples until one was taken at `since` or later. */
    async fresh(since) {
      for (let tries = 0; tries < 3 && (state.sample?.at ?? -1) < since; tries += 1)
        await sampler.ask();
    },
  });
  const sweep = createSweep({
    ...{ state, stops, say, platform, clock },
    tell: () => tell("sweep"),
  });
  const readers = readersFor(platform);
  const waits = createWaits({
    ...{ clock, run: runner.run, t: say.t },
    reader: readers === "unsupported" ? undefined : readers.listeners,
    /** A sample, and the listener it has on `port`. */
    async named(port) {
      await sampler.ask();
      const row = state.rows.find((one) => one.port === port);
      return row && answerOf(row);
    },
  });

  const ports = {
    state,
    stops,
    sweep,
    watches: watching.watches,
    watching,
    /** Hear every change. @param {(change: Change) => void} hear */
    on: (hear) => heard.add(hear),
    start() {
      void Promise.resolve(ctx.settings.get("interval")).then(setPace, () => {});
      void Promise.resolve(ctx.settings.get("grace")).then(setGrace, () => {});
      ctx.settings.onChange((/** @type {any} */ { key, value }) => {
        if (key === "interval") setPace(value);
        if (key === "grace") setGrace(value);
        watching.setting(key, value);
      });
      if (look) sampler.start();
      watching.start();
    },
    close() {
      sampler.close();
      runner.close();
    },
    /** Run one of the app's commands. @param {string} id @param {any} [args] @param {any} [from] */
    run(id, args, from) {
      const command = commands[id];
      if (!command) throw new Error(`no command ${id}`);
      return command(args ?? {}, from);
    },
    /** Show only what `filters` lets through. @param {import("./model.js").Filters} filters */
    narrow(filters) {
      const set = Object.entries(filters).filter(([, value]) => value && value.length !== 0);
      state.filters = Object.fromEntries(set);
      state.shown = matching(state.rows, state.filters, say);
      tell("filters");
    },
    /** Show a row's detail, or none. @param {string | null} id */
    select(id) {
      state.selected = id;
      tell("detail");
    },
    /** The person asks again: for what they refused, and for what did not answer. */
    async again() {
      const programs = PROGRAMS[/** @type {"macos"} */ (platform)] ?? [];
      const refused = state.problem?.kind === "refused";
      if (refused && !(await request({ permission: "proc:spawn", commands: programs }))) return;
      const ids = sources.refused();
      if (!refused && ids.length > 0) await request({ permission: "cmd:invoke", ids });
      sources.again();
      Object.assign(state, { problem: null, uninstalled: null });
      tell("filters");
      sampler.soon();
    },
    /** The person installs the official app a source needs (ADR 0911), then everything is asked again. */
    async install(/** @type {string} */ app) {
      const label = state.missing.find((one) => one.app === app)?.label ?? app;
      state.uninstalled = null;
      try {
        await ctx.commands.run("desk.apps.install-official", { app });
      } catch (error) {
        log("warn", `${app} was not installed`, { why: String(error) });
        // What the person stopped needs no words.
        const stopped = /** @type {{ code?: string }} */ (error)?.code === "cancelled";
        if (!stopped) state.uninstalled = { id: app, app: label, error };
        tell("filters");
        return;
      }
      sources.again();
      sampler.soon();
    },
  };

  async function newest() {
    const at = state.sample?.at ?? Number.NEGATIVE_INFINITY;
    const old = clock.now() - at >= seconds * 1000;
    if (look && (old || state.problem)) await sampler.ask();
    if (state.problem || !state.sample) throw new Error(problemText(state.problem, say));
    return { at: state.sample.at, rows: state.rows, sample: state.sample };
  }
  /** @type {Record<string, (args: any, from?: any) => any>} */
  const commands = {
    ...commandsOf({
      ...{ rows: () => state.rows, filters: () => state.filters, narrow: ports.narrow, t: say.t },
      ...{ find: () => tell("find"), newest },
    }),
    ...stopCommandOf({ stops, newest, t: say.t }),
    "endue.ports.wait": (args) => waits.wait(args),
    "endue.ports.left": async (args) => {
      const { at, rows, sample } = await newest();
      const left = leftOf(sample.answer.processes, rows, { say, platform });
      return { at: new Date(at).toISOString(), left: narrowLeft(left, args, say.t) };
    },
    "endue.ports.sweep": () => sweep.open(),
  };

  function setPace(/** @type {unknown} */ value) {
    const fits = Number.isInteger(value) && Number(value) >= 1 && Number(value) <= 30;
    seconds = fits ? Number(value) : PACE;
    sampler.plan();
  }

  function setGrace(/** @type {unknown} */ value) {
    const fits = Number.isInteger(value) && Number(value) >= 1 && Number(value) <= 60;
    grace = fits ? Number(value) : GRACE;
  }

  /** Ask for a permission, on the person's own press. @param {object} permission */
  async function request(permission) {
    const params = { permission, reason: say.t("ask.reason"), duration: "always", again: true };
    const answer = await ctx.bridge.call("perm.request", params).catch(() => undefined);
    return answer?.granted === true;
  }

  return { ...ports, commands: Object.keys(commands) };
}

/** What the log says of a row: never an owner's own words, and the command line as it is masked. */
const noted = (/** @type {Row} */ { port, pid, owner, command }) => ({
  ...{ port, pid, owner: owner.kind, command },
});
