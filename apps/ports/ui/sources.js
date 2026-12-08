// The three commands that say what the desk itself started: agent runs, terminal tabs and containers.
// One that does not answer leaves its owner kind out, and is asked again after a while.
import { maskCommand } from "@endue-ai/owners/index.js";

/** How long a sample waits for a command, and how long one that failed is left alone. */
const WAIT_MS = 3_000;
const AGAIN_MS = 30_000;

const list = (/** @type {any} */ rows) => {
  if (!Array.isArray(rows)) throw new Error("not a list");
  return rows;
};

/** Each source's command, and the rows its answer holds. */
const SOURCES = [
  { name: "runs", id: "desk.agents.runs", rows: (/** @type {any} */ answer) => list(answer?.runs) },
  {
    ...{ name: "terminals", id: "endue.terminal.sessions" },
    // A tab's title may be the command line that runs in it.
    rows: (/** @type {any} */ answer) =>
      list(answer).map((tab) => ({ ...tab, title: maskCommand(String(tab.title)).command })),
  },
  {
    ...{ name: "containers", id: "endue.docker-studio.containers" },
    rows: (/** @type {any} */ answer) => list(answer).filter((one) => Array.isArray(one.ports)),
  },
];

/**
 * @param {{
 *   ask: (id: string) => Promise<any>,
 *   clock: import("./sampler.js").Clock,
 *   log: (level: string, message: string, fields?: object) => void,
 * }} deps
 */
export function createSources({ ask, clock, log }) {
  const all = SOURCES.map((source) => ({ ...source, asking: false, until: 0, off: "" }));

  /** @param {typeof all[number]} one */
  async function read(one) {
    if (one.asking || clock.now() < one.until) return undefined;
    one.asking = true;
    const answer = ask(one.id).finally(() => {
      one.asking = false;
    });
    answer.catch(() => {});
    /** @type {any} */
    let timer;
    const late = new Promise((_, reject) => {
      timer = clock.setTimeout(() => reject(new Error("no answer")), WAIT_MS);
    });
    try {
      const rows = one.rows(await Promise.race([answer, late]));
      one.off = "";
      return rows;
    } catch (error) {
      const why = /** @type {{ code?: string }} */ (error)?.code ?? "failed";
      if (!one.off) log("warn", `${one.id} is left out`, { why });
      one.off = why;
      one.until = clock.now() + AGAIN_MS;
      return undefined;
    } finally {
      clock.clearTimeout(timer);
    }
  }

  return {
    /** The rows of each source that answers, as `join` takes them. */
    read: async () =>
      Object.fromEntries(await Promise.all(all.map(async (one) => [one.name, await read(one)]))),
    /** The sources left out. */
    off: () => all.filter((one) => one.off).map(({ name }) => name),
    /** The commands the person or a rule refused. */
    refused: () => all.filter((one) => one.off === "permission_denied").map(({ id }) => id),
    /** Ask every one with the next sample. */
    again() {
      for (const one of all) Object.assign(one, { until: 0, asking: false });
    },
  };
}
