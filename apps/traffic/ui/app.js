// The app without its page: what the last look saw, the journal it goes into, and when the next is taken.
import { readersFor } from "@endue-ai/owners/index.js";
import { worded } from "@endue-ai/ui";
import { commandsOf } from "./commands.js";
import { createJournal, hoursOf } from "./journal.js";
import { createLook } from "./look.js";
import { createModel } from "./model.js";
import { readerFor } from "./readers.js";
import { createRunner, Trouble } from "./run.js";
import { createSampler } from "./sampler.js";
import { createSources } from "./sources.js";

/** The seconds between two looks, unless `endue.traffic.interval` says otherwise. */
const PACE = 2;
/** How long after a look that failed the next is taken. */
const AGAIN_MS = 30_000;

/**
 * Why there is nothing to show; `error` is what the desk or the system said of it.
 * @typedef {{ kind: "refused" | "missing" | "failed" | "unsupported", program: string, error?: unknown }} Problem
 */

/**
 * @param {any} ctx the SDK's context
 * @param {{ clock: import("./sampler.js").Clock, page: import("./sampler.js").Page,
 *   platform: string | undefined, say: ReturnType<typeof import("./words.js").createWords>,
 *   watching?: () => boolean,
 *   judged?: Parameters<typeof commandsOf>[0]["judged"] }} host `watching` is whether it also looks
 *   out of sight; `judged` how the rules judged a destination
 */
export function createTraffic(ctx, { clock, page, platform, say, watching = () => false, judged }) {
  const state = {
    /** @type {import("./model.js").Look | null} */
    look: null,
    /** @type {Problem | null} */
    problem: null,
    /** The sources left out. @type {string[]} */
    off: [],
    /** What came of the last time the journal was cleared. @type {"cleared" | { error: unknown } | null} */
    cleared: null,
    /** How many times it was cleared. */
    clears: 0,
    /** The agent runs and terminal tabs the commands last answered, by run and by session. */
    runs: /** @type {Map<string, any>} */ (new Map()),
    tabs: /** @type {Map<string, any>} */ (new Map()),
  };
  /** @type {Set<() => void>} */
  const heard = new Set();
  const tell = () => {
    for (const hear of heard) hear();
  };
  const log = (/** @type {string} */ level, /** @type {string} */ message, fields = {}) =>
    void Promise.resolve(ctx.log.write(level, message, fields)).catch(() => {});

  let seconds = PACE;
  let names = false;
  // No hour goes before the setting says how many stay.
  let keep = Number.POSITIVE_INFINITY;
  /** @type {(() => void) | undefined} */
  let offPage;
  const sources = createSources({ ask: (id) => ctx.commands.run(id), clock, log });
  const runner = createRunner({ bridge: ctx.bridge, clock });
  const look = createLook({ run: runner.run, sources, clock, platform, names: () => names });
  const model = createModel();
  const journal = createJournal({ bridge: ctx.bridge, clock, keep: () => keep, log });
  if (!look) state.problem = { kind: "unsupported", program: "" };

  const sampler = createSampler({
    ...{ clock, page, watching },
    pace: () => (state.problem ? AGAIN_MS : seconds * 1000),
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
    const taken = model.take(sample);
    Object.assign(state, { look: taken, problem: null, off: sources.off() });
    const { runs, terminals } = sample.feeds ?? {};
    if (runs) state.runs = new Map(runs.map((/** @type {any} */ run) => [run.runId, run]));
    if (terminals)
      state.tabs = new Map(terminals.map((/** @type {any} */ tab) => [tab.session, tab]));
    const ended = journal.add(taken);
    // Out of sight the page may be unloaded at any time.
    if (ended || page.hidden()) void save();
    tell();
  }

  function fail(/** @type {unknown} */ error) {
    const known = error instanceof Trouble;
    state.problem = known
      ? { kind: error.kind, program: error.program, error: error.cause ?? error.message }
      : { kind: "failed", program: "", error };
    log("error", "could not look", { why: String(error) });
    tell();
  }

  const save = () => journal.save().then(tell);

  const app = {
    state,
    destinations: () => journal.destinations(),
    lines: journal.lines,
    gap: journal.gap,
    /** What is wrong with the journal's files, or null. */
    trouble: journal.trouble,
    /** Hear every change. @param {() => void} hear */
    on: (hear) => heard.add(hear),
    start() {
      void setting("interval", setPace);
      void setting("lookup-names", setNames);
      void setting("keep", setKeep).then(journal.load).then(tell);
      ctx.settings.onChange((/** @type {any} */ { key, value }) => {
        if (key === "interval") setPace(value);
        if (key === "lookup-names") setNames(value);
        if (key === "keep") setKeep(value);
      });
      offPage = page.onChange(() => {
        if (page.hidden()) void save();
      });
      if (look) sampler.start();
    },
    /** Write what is not written yet. */
    save,
    /** What `watching` answers is another: plan the next look again. */
    replan: () => sampler.plan(),
    close() {
      offPage?.();
      sampler.close();
      runner.close();
    },
    /** Run one of the app's commands. @param {string} id @param {any} [args] */
    run(id, args) {
      const command = commands[id];
      if (!command) throw new Error(`no command ${id}`);
      return command(args ?? {});
    },
    /** The person asks again: for what they refused, and for what did not answer. */
    async again() {
      const refused = state.problem?.kind === "refused";
      const commands = programsOf(platform);
      if (refused && !(await request({ permission: "proc:spawn", commands }))) return;
      const ids = sources.refused();
      if (!refused && ids.length > 0) await request({ permission: "cmd:invoke", ids });
      sources.again();
      state.problem = null;
      tell();
      sampler.soon();
    },
  };

  const commands = commandsOf({
    t: say.t,
    judged,
    async newest() {
      const at = state.look?.at ?? Number.NEGATIVE_INFINITY;
      const old = Math.abs(clock.now() - at) >= seconds * 1000;
      if (look && (old || state.problem)) await sampler.ask();
      if (state.problem || !state.look) throw new Error(problemText(state.problem, say));
      return state.look;
    },
    async destinations(since) {
      if (!look) throw new Error(problemText(state.problem, say));
      await journal.load();
      return journal.destinations(since);
    },
    async clear() {
      try {
        await journal.clear();
        state.cleared = "cleared";
        state.clears += 1;
      } catch (error) {
        state.cleared = { error };
        throw worded("The journal could not be moved to the Trash.", error, "en");
      } finally {
        tell();
      }
    },
  });

  /** @param {string} key @param {(value: unknown) => void} set */
  const setting = (key, set) =>
    Promise.resolve(ctx.settings.get(key)).then(set, () => set(undefined));

  function setPace(/** @type {unknown} */ value) {
    const fits = Number.isInteger(value) && Number(value) >= 1 && Number(value) <= 30;
    seconds = fits ? Number(value) : PACE;
    sampler.plan();
  }

  function setNames(/** @type {unknown} */ value) {
    names = value === true;
  }

  function setKeep(/** @type {unknown} */ value) {
    keep = hoursOf(value);
  }

  /** Ask for a permission, on the person's own press. @param {object} permission */
  async function request(permission) {
    const params = { permission, reason: say.t("ask.reason"), duration: "always", again: true };
    const answer = await ctx.bridge.call("perm.request", params).catch(() => undefined);
    return answer?.granted === true;
  }

  return { ...app, commands: Object.keys(commands) };
}

/** The programs a look runs. */
function programsOf(/** @type {string | undefined} */ platform) {
  const [reader, owned] = [readerFor(platform), readersFor(platform)];
  if (reader === "unsupported" || owned === "unsupported") return [];
  return [...reader.programs, owned.processes.program];
}

/**
 * What went wrong, in a sentence.
 * @param {Problem | null} problem @param {{ t: (id: string, params?: any) => string }} say
 */
export const problemText = (problem, { t }) =>
  t(`problem.${problem?.kind ?? "failed"}`, { program: problem?.program ?? "" });
