// One sample: the readers' programs, the source commands beside them, and the owners' join of it all.
import { join, readersFor } from "@endue-ai/owners/index.js";
import { late, Trouble } from "./run.js";

/** How long what git says of a folder stands, and how many are asked at once. */
const KEEP_MS = 30_000;
const AT_ONCE = 4;

/**
 * @typedef {Extract<ReturnType<typeof import("@endue-ai/owners/index.js").join>, object>} Answer
 * @typedef {{ at: number, answer: Answer, holders: Set<number>, user: string }} Sample `holders`
 *   are the pids the sources named; `user` the person, as the readers' programs ran.
 */

/**
 * @param {{
 *   run: ReturnType<typeof import("./run.js").createRunner>["run"],
 *   sources: Pick<ReturnType<typeof import("./sources.js").createSources>, "read">,
 *   clock: import("./sampler.js").Clock,
 *   platform: string | undefined,
 * }} deps
 */
export function createLook({ run, sources, clock, platform }) {
  const readers = readersFor(platform);
  if (readers === "unsupported") return undefined;
  /** What the join before this one leaves it. @type {any} */
  let history;
  /** What git and its check answered lately. @type {Map<string, { at: number, value: any }>} */
  let kept = new Map();

  /**
   * What a reader answers of a key, read again once it is old. Only this sample's keys stay.
   * @param {Map<string, { at: number, value: any }>} next
   */
  async function keep(next, /** @type {string} */ key, /** @type {() => Promise<any>} */ read) {
    const old = kept.get(key);
    const fresh = old && clock.now() - old.at < KEEP_MS;
    const entry = fresh ? old : { at: clock.now(), value: await read() };
    next.set(key, entry);
    return entry.value;
  }

  /** What a program that has to answer says. */
  async function table(/** @type {any} */ reader, /** @type {AbortSignal} */ signal) {
    const { text, complained, log, code } = await run(reader, {}, signal);
    const { program } = reader;
    if (code === null) throw new Trouble("failed", program, { cause: late(program) });
    if (code !== 0 && complained && !text) throw new Trouble("failed", program, { log });
    return reader.parse(text);
  }

  /** What a program says that a sample can do without: nothing when it does not run. */
  async function extra(
    /** @type {any} */ reader,
    /** @type {object} */ options,
    /** @type {AbortSignal} */ signal,
  ) {
    try {
      const { text } = await run(reader, options, signal);
      // Half an answer is none, and is not to be kept.
      signal.throwIfAborted();
      return reader.parse(text);
    } catch (error) {
      if (error instanceof Trouble && error.kind !== "refused") return undefined;
      throw error;
    }
  }

  /** The project of each folder, or undefined when there is no git to say. */
  async function projectsOf(/** @type {string[]} */ folders, /** @type {AbortSignal} */ signal) {
    const next = new Map();
    const tools =
      !("tools" in readers) || (await keep(next, "", () => extra(readers.tools, {}, signal)));
    /** @type {Record<string, any>} */
    const projects = {};
    const queue = tools ? [...folders] : [];
    let found = Boolean(tools);
    const worker = async () => {
      for (let folder = queue.shift(); folder !== undefined; folder = queue.shift()) {
        const at = folder;
        const project = await keep(next, at, () => extra(readers.project, { folder: at }, signal));
        if (project === undefined) found = false;
        else projects[at] = project;
      }
    };
    await Promise.all(Array.from({ length: AT_ONCE }, worker));
    kept = next;
    return found ? projects : undefined;
  }

  /** @param {AbortSignal} signal @returns {Promise<Sample>} */
  return async function look(signal) {
    const at = clock.now();
    const [processes, listeners, feeds] = await Promise.all([
      table(readers.processes, signal),
      table(readers.listeners, signal),
      sources.read(),
    ]);
    if (processes.length === 0) throw new Trouble("failed", readers.processes.program);
    const listening = new Set(listeners.map((/** @type {any} */ one) => one.pid));
    const held = processes.filter((/** @type {any} */ one) => listening.has(one.pid));
    const pids = held.map((/** @type {any} */ one) => one.pid);
    const folders = pids.length > 0 ? await extra(readers.folders, { pids }, signal) : [];
    const wanted = new Set(pids);
    const own = folders?.filter((/** @type {any} */ one) => wanted.has(one.pid) && one.folder);
    const names = [...new Set(own?.map((/** @type {any} */ one) => one.folder))];
    const projects = await projectsOf(/** @type {string[]} */ (names), signal);
    // The system names the processes of the person's own sockets only, so theirs are the person's.
    const user = held[0]?.user ?? "";
    const answer = join({
      ...{ platform, processes, listeners, folders, foldersOf: pids, history, ...feeds },
      ...(projects ? { projects } : { tools: false }),
      user,
      at: new Date(at).toISOString(),
    });
    history = answer.history;
    const holders = [...(feeds.runs ?? []), ...(feeds.terminals ?? [])].map(({ pid }) => pid);
    return { at, answer, user, holders: new Set(holders.filter((pid) => pid !== undefined)) };
  };
}
