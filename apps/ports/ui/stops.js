// A stop, from the review to what is left: the same process checked again right before the signal,
// terminate or the owner's way first, a look after the grace, and Force stop or the direct signal
// only as the person's own second act. Every stop, refused and cancelled ones too, is recorded.
import { nameOf } from "@endue-ai/owners/kinds.js";
import { readersFor } from "@endue-ai/owners/readers.js";
import { KILL, send } from "./kill.js";
import { late } from "./run.js";
import { descendants, lineOf, reviewOf } from "./stop-model.js";

/** How long after Force stop the app looks again, and how many stops the record keeps. */
const AFTER_KILL_MS = 1_000;
const KEEP = 200;
const ALIVE = new AbortController().signal;

/** @typedef {import("./stop-model.js").Entry} Entry */
/** @typedef {import("./stop-model.js").Refused} Refused */
/**
 * @typedef {ReturnType<typeof reviewOf> & { id: number, asker: string, skipped: Refused[],
 *   joined: Refused[], running: Entry[], stopped: Entry[], force: boolean, direct: boolean,
 *   trouble: boolean, why?: unknown, unasked: Array<{ name: string, error: unknown }>,
 *   phase: "review" | "refused" | "stopping" | "waiting" | "after",
 *   ports?: { free: number[], held: Array<{ port: number, pid: number | null, process: string | null }> } }} Review
 * @typedef {{ at: string, asker: string, way: "gentle" | "forced",
 *   outcome: "stopped" | "running" | "refused" | "cancelled", reason?: string,
 *   processes: Array<{ pid: number, name: string, command?: string, ports?: number[] }> }} Record
 */

/**
 * @param {{
 *   clock: import("./sampler.js").Clock,
 *   run: ReturnType<typeof import("./run.js").createRunner>["run"],
 *   platform: string | undefined,
 *   state: { sample: import("./look.js").Sample | null, rows: import("./model.js").Row[] },
 *   fresh: (since: number) => Promise<unknown>,
 *   grace: () => number,
 *   invoke: (id: string, args: object) => Promise<any>,
 *   store: { get(): any, set(value: any): void },
 *   log: (level: string, message: string, fields?: object) => void,
 *   show: () => void,
 *   tell: () => void,
 *   t: (id: string, params?: Record<string, string | number>) => string,
 *   list: (words: string[]) => string,
 * }} deps
 */
export function createStops(deps) {
  const { clock, run, platform, state, invoke, store, log, tell, t } = deps;
  const readers = readersFor(platform);
  const reader = readers === "unsupported" ? undefined : readers.processes;
  let count = 0;
  /** @type {((outcome: any) => void) | undefined} */
  let settle;
  const name = (/** @type {{ command: string }} */ one) =>
    nameOf(one.command, /** @type {"macos"} */ (platform));

  /** A refusal in a sentence. @param {string} reason @param {{ pid?: number, name?: string }} [one] */
  const sentence = (reason, one = {}) =>
    t(`refused.${reason.replace(/-(\w)/g, (_, letter) => letter.toUpperCase())}`, {
      ...{ name: one.name ?? "", pid: one.pid ?? "" },
    });

  /** @param {Record} record */
  function write(record) {
    const old = /** @type {{ stops?: Record[] }} */ (store.get() ?? {});
    store.set({ ...old, stops: [record, ...(old.stops ?? [])].slice(0, KEEP) });
    log("info", "stop", record);
  }

  /** @param {Review} review @param {Partial<Record>} what */
  function record(review, what) {
    const each = review.entries.length > 0 ? review.entries : review.refused;
    const processes = each.map(({ pid, name, command, ports }) => ({
      ...{ pid, name },
      ...(command === undefined ? {} : { command }),
      ...(ports === undefined ? {} : { ports }),
    }));
    const at = new Date(clock.now()).toISOString();
    write({ at, asker: review.asker, way: "gentle", outcome: "stopped", processes, ...what });
  }

  /** @param {Review | null} review */
  const set = (review) => {
    stops.review = review;
    tell();
  };

  /** The process table as it is now, by pid. */
  async function table() {
    if (!reader) return new Map();
    const { text, code } = await run(reader, {}, ALIVE);
    if (code === null || (code !== 0 && !text)) throw new Error("the process table did not come");
    const rows = /** @type {import("./stop-model.js").Entry[]} */ (reader.parse(text));
    return new Map(rows.map((one) => [one.pid, one]));
  }

  /** The entries still the process the review showed; the others with why not. */
  async function same(/** @type {Review} */ review, /** @type {Entry[]} */ entries) {
    const now = await table().catch(() => undefined);
    const go = [];
    for (const entry of entries) {
      const one = now?.get(entry.pid);
      const reason = !now ? "changed" : !one ? "gone" : undefined;
      const moved = one && (one.started !== entry.started || one.command !== entry.command);
      if (reason || moved) review.skipped.push({ ...entry, reason: reason ?? "changed" });
      else go.push(entry);
    }
    return { go, now };
  }

  /** Wait the grace, or a moment after a kill, then a sample at least as new. */
  function wait(/** @type {number} */ ms) {
    return new Promise((done) => clock.setTimeout(done, ms));
  }

  /** What the new sample says of the processes and the ports. @param {Review} review */
  function look(review) {
    const processes = state.sample?.answer.processes ?? [];
    const alive = (/** @type {Entry} */ entry) =>
      processes.some((one) => one.pid === entry.pid && one.started === entry.started);
    const sent = review.entries.filter(({ via }) => via);
    review.running = sent.filter(alive);
    review.stopped = sent.filter((entry) => !alive(entry));
    review.force = review.running.some(({ via }) => via === "TERM");
    review.direct = review.running.some(({ via }) => via === "owner");
    const ports = [...new Set(sent.flatMap((entry) => entry.ports))].sort((a, b) => a - b);
    const held = ports.flatMap((port) =>
      state.rows
        .filter((row) => row.port === port)
        .map((row) => ({ port, pid: row.pid, process: row.process })),
    );
    const taken = new Set(held.map(({ port }) => port));
    review.ports = { free: ports.filter((port) => !taken.has(port)), held };
    review.phase = "after";
  }

  /** What an asker is answered once the stop has had its look. @param {Review} review */
  const outcomeOf = (review) => {
    const short = (/** @type {Refused | Entry} */ { pid, name, ports }) => ({ pid, name, ports });
    return {
      ...{ stopped: review.stopped.map(short), running: review.running.map(short) },
      skipped: review.skipped.map(({ pid, name, reason }) => ({ pid, name, reason })),
      joined: review.joined.map(({ pid, name }) => ({ pid, name })),
      ...{ free: review.ports?.free ?? [], held: review.ports?.held ?? [] },
      ...{ force: review.force, direct: review.direct, trouble: review.trouble },
    };
  };

  /**
   * Send a signal to the entries still themselves, or ask their owners, then look after `ms`.
   * @param {Review} review @param {Entry[]} entries @param {"owner" | "TERM" | "KILL"} how
   * @param {number} ms
   */
  async function act(review, entries, how, ms) {
    review.phase = "stopping";
    tell();
    const { go } = await same(review, entries);
    const signalled = how === "owner" ? go.filter(({ way }) => way === "signal") : go;
    const owned = how === "owner" ? go.filter(({ way }) => way !== "signal") : [];
    const signal = how === "KILL" ? "KILL" : "TERM";
    const pids = signalled.map(({ pid }) => pid);
    const why =
      pids.length > 0 &&
      (await send(run, signal, pids, ALIVE).then(
        ({ code }) => code === null && late(KILL),
        (error) => error.cause ?? error,
      ));
    const sent = !why;
    for (const entry of sent ? signalled : []) entry.via = signal;
    // A signal that could not go reached nothing: those stay running, the review says why, and
    // nothing more is offered for them.
    const missed = sent ? [] : signalled;
    if (!sent) Object.assign(review, { trouble: true, why });
    review.unasked = [];
    await Promise.all(ownersOf(owned).map((one) => ask(review, one)));
    if (owned.length === 0 && !signalled.some(({ via }) => via)) {
      review.phase = "after";
      review.running = missed;
      tell();
      return;
    }
    review.phase = "waiting";
    tell();
    const since = clock.now();
    await wait(ms);
    await deps.fresh(since + ms);
    look(review);
    review.running.push(...missed);
    tell();
  }

  /** One request for each owner. @param {Entry[]} entries */
  function ownersOf(entries) {
    /** @type {Map<string, { id: string, args: object, entries: Entry[] }>} */
    const asks = new Map();
    for (const entry of entries) {
      const { owner } = entry;
      entry.via = "owner";
      const [id, args] =
        entry.way === "run"
          ? ["desk.agents.stop", { runId: owner.runId }]
          : entry.way === "terminal"
            ? ["endue.terminal.interrupt", { session: owner.session }]
            : ["endue.docker-studio.stop", { containers: [owner.container] }];
      const key = `${id} ${JSON.stringify(args)}`;
      const one = asks.get(key) ?? { id, args, entries: [] };
      one.entries.push(entry);
      asks.set(key, one);
    }
    return [...asks.values()];
  }

  /** @param {Review} review @param {{ id: string, args: object, entries: Entry[] }} one */
  async function ask(review, { id, args, entries }) {
    try {
      await invoke(id, args);
    } catch (error) {
      review.unasked.push({ name: deps.list(entries.map(({ name }) => name)), error });
      log("warn", `${id} did not stop it`, { why: String(error) });
    }
  }

  const stops = {
    /** @type {Review | null} */
    review: null,

    /**
     * Open the review of stopping `targets`. Answers once the stop had its look, or was refused or
     * cancelled. An agent's refusal is answered without showing anything.
     * @param {Array<{ pid: number, started: string }>} targets
     * @param {{ asker?: string, tree?: boolean }} [options]
     */
    open(targets, { asker = "person", tree = false } = {}) {
      if (stops.review?.phase === "review") stops.cancel();
      const built = build(targets, tree);
      if (!built) return Promise.resolve({ refused: "gone", sentence: sentence("gone") });
      count += 1;
      /** @type {Review} */
      const review = { ...built, id: count, asker, ...empty() };
      if (review.phase === "refused") {
        const reason = review.reason ?? "gone";
        record(review, { outcome: "refused", reason });
        const outcome = { refused: reason, sentence: sentence(reason, review.refused[0]) };
        if (asker === "person") set(review);
        return Promise.resolve(outcome);
      }
      set(review);
      deps.show();
      return new Promise((resolve) => {
        settle = resolve;
      });
    },

    /** The review again, with or without what the targets started. @param {boolean} on */
    tree(on) {
      const review = stops.review;
      if (review?.phase !== "review") return;
      const built = build(review.targets, on);
      if (built) set({ ...review, ...built, phase: "review" });
    },

    /** The person's Stop. Answers what came of it. */
    async confirm() {
      const review = stops.review;
      if (!review) return undefined;
      if (review.phase === "refused")
        return { refused: review.reason, sentence: sentence(review.reason ?? "gone") };
      if (review.phase !== "review") return undefined;
      const now = await table().catch(() => undefined);
      if (review.tree && now)
        for (const target of review.entries.filter(({ root }) => root))
          for (const one of descendants([...now.values()], target.pid))
            if (![...review.entries, ...review.refused].some(({ pid }) => pid === one.pid))
              review.joined.push({ pid: one.pid, name: name(one), reason: "changed" });
      await act(review, review.entries, "owner", deps.grace() * 1000);
      const running = review.running.length > 0;
      record(review, { outcome: running ? "running" : "stopped" });
      const outcome = outcomeOf(review);
      settle?.(outcome);
      settle = undefined;
      return outcome;
    },

    /** The person's Force stop: kill what terminate left running. */
    async force() {
      const review = stops.review;
      if (review?.phase !== "after" || !review.force) return;
      await act(
        review,
        review.running.filter(({ via }) => via === "TERM"),
        "KILL",
        AFTER_KILL_MS,
      );
      record(review, { way: "forced", outcome: review.running.length ? "running" : "stopped" });
    },

    /** The person's direct signal, once an owner's way did not stop them. */
    async direct() {
      const review = stops.review;
      if (review?.phase !== "after" || !review.direct) return;
      const owned = review.running.filter(({ via }) => via === "owner");
      await act(review, owned, "TERM", deps.grace() * 1000);
      record(review, { outcome: review.running.length ? "running" : "stopped" });
    },

    /** Close the review; one not yet confirmed is a cancelled stop. */
    cancel() {
      const review = stops.review;
      if (!review) return;
      if (review.phase === "review") {
        record(review, { outcome: "cancelled" });
        settle?.({ refused: "cancelled", sentence: sentence("cancelled") });
        settle = undefined;
      }
      set(null);
    },

    /** The folder and the line to start a stopped process again, or nothing. @param {number} pid */
    again(pid) {
      const entry = stops.review?.stopped?.find((one) => one.pid === pid && one.root);
      return entry && { folder: entry.folder, line: lineOf(entry.command) };
    },

    /** A desk terminal in its folder with the line typed, never run. @param {number} pid */
    async startAgain(pid) {
      const again = stops.again(pid);
      if (!again) return;
      const session = await invoke("endue.terminal.new", again.folder ? { cwd: again.folder } : {});
      await invoke("endue.terminal.send", { session, text: again.line, enter: false });
    },

    /** Every stop recorded, the newest first. @returns {Record[]} */
    records: () => /** @type {{ stops?: Record[] } | undefined} */ (store.get())?.stops ?? [],

    /** The seconds terminate has. */
    grace: () => deps.grace(),
    sentence,
  };

  /** @param {Array<{ pid: number, started: string }>} targets @param {boolean} tree */
  function build(targets, tree) {
    if (!state.sample || !reader) return undefined;
    const options = { tree, platform: platform ?? "", reader: reader.program, rows: state.rows };
    return reviewOf(state.sample, targets, { ...options, name });
  }

  return stops;
}

/** What a review holds before its stop. */
const empty = () => ({
  ...{ skipped: [], joined: [], running: [], stopped: [] },
  ...{ force: false, direct: false, trouble: false, unasked: [] },
});
