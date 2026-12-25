// What a stop would do, worked out from one sample: who gets the signal or goes through its owner,
// what is refused and why, and the ports then free. No DOM and no program.
import { isInit } from "@endue-ai/owners/kinds.js";

/** @typedef {import("./look.js").Sample} Sample */
/** @typedef {import("./look.js").Answer["processes"][number]} Process */
/** @typedef {"system" | "other-user" | "init" | "desk" | "changed" | "gone"} Reason */
/** @typedef {"signal" | "run" | "terminal" | "container"} Way */
/**
 * A process the stop reaches. `via` is how it was asked to end: through its owner, terminate or kill.
 * @typedef {{ pid: number, started: string, name: string, command: string, user: string,
 *   owner: Process["owner"], ports: number[], memory: number, folder: string | null, way: Way,
 *   root: boolean, via?: "owner" | "TERM" | "KILL", failed?: boolean }} Entry
 * @typedef {{ pid: number, started?: string, name: string, command?: string, ports?: number[],
 *   reason: Reason }} Refused
 */

const OWNED = new Set(["run", "terminal", "container"]);
const program = (/** @type {string} */ command) =>
  (command.split(/\s/, 1)[0] ?? "").split("/").pop() ?? "";

/**
 * The desk's own processes: the parent of the reader's own process (or, without that row, the
 * process of `endue-desk`) and what it started that no run or terminal tab holds.
 * @param {Process[]} processes @param {Set<number>} holders @param {string} reader
 */
export function deskOf(processes, holders, reader) {
  const byPid = new Map(processes.map((one) => [one.pid, one]));
  const self = processes.find(({ command }) => command.startsWith(`${reader} -ww `));
  const desk =
    self?.ppid ?? processes.find(({ command }) => program(command) === "endue-desk")?.pid;
  /** @type {Map<number, boolean>} */
  const known = new Map();
  /** @param {number} pid @returns {boolean} */
  const own = (pid) => {
    if (desk === undefined) return false;
    const seen = [];
    let at = byPid.get(pid);
    let answer = false;
    while (at && !known.has(at.pid) && !seen.includes(at.pid)) {
      seen.push(at.pid);
      if (at.pid === desk) answer = true;
      if (at.pid === desk || holders.has(at.pid) || at.pid <= 1) break;
      at = byPid.get(at.ppid);
    }
    if (at && known.has(at.pid) && !seen.includes(at.pid)) answer = Boolean(known.get(at.pid));
    for (const one of seen) known.set(one, answer && !holders.has(one));
    return known.get(pid) ?? false;
  };
  return own;
}

/** The processes a process started, its children's too, as the table holds them. */
export function descendants(/** @type {Process[]} */ processes, /** @type {number} */ pid) {
  /** @type {Map<number, Process[]>} */
  const children = new Map();
  for (const one of processes) children.set(one.ppid, [...(children.get(one.ppid) ?? []), one]);
  const found = [];
  const queue = [...(children.get(pid) ?? [])];
  for (let at = queue.shift(); at; at = queue.shift()) {
    if (at.pid === pid || found.includes(at)) continue;
    found.push(at);
    queue.push(...(children.get(at.pid) ?? []));
  }
  return found;
}

/**
 * Why Ports leaves a process alone, or nothing.
 * @param {Process} one @param {{ user: string, platform: string, own: (pid: number) => boolean,
 *   byPid: Map<number, Process> }} what
 * @returns {Reason | undefined}
 */
function refusal(one, { user, platform, own, byPid }) {
  if (one.pid <= 1 || isInit(one.pid, byPid.get(one.pid), /** @type {"macos"} */ (platform)))
    return "init";
  if (own(one.pid)) return "desk";
  if (one.user !== user) return "other-user";
  return one.owner.kind === "system" ? "system" : undefined;
}

/**
 * The review of a stop: what each target and, with `tree`, everything it started will get.
 * @param {Sample} sample
 * @param {Array<{ pid: number, started: string }>} targets
 * @param {{ tree: boolean, platform: string, reader: string,
 *   rows: Array<{ port: number, pid: number | null }>, name: (one: Process) => string }} options
 */
export function reviewOf(sample, targets, { tree, platform, reader, rows, name }) {
  const { processes } = sample.answer;
  const byPid = new Map(processes.map((one) => [one.pid, one]));
  const own = deskOf(processes, sample.holders, reader);
  const user = sample.user || processes.find((one) => own(one.pid))?.user || "";
  /** @type {Entry[]} */
  const entries = [];
  /** @type {Refused[]} */
  const refused = [];
  let family = 0;
  const add = (/** @type {Process} */ one, /** @type {boolean} */ root) => {
    if ([...entries, ...refused].some(({ pid }) => pid === one.pid)) return;
    const ports = [...new Set((one.listens ?? []).map(({ port }) => port))].sort((a, b) => a - b);
    const base = { pid: one.pid, started: one.started, name: name(one), command: one.command };
    const reason = refusal(one, { user, platform, own, byPid });
    if (reason) refused.push({ ...base, ports, reason });
    else {
      const way = /** @type {Way} */ (OWNED.has(one.owner.kind) ? one.owner.kind : "signal");
      const folder = one.folder ?? null;
      const memory = one.rss * 1024;
      entries.push({ ...base, user: one.user, owner: one.owner, ports, memory, folder, way, root });
    }
  };
  for (const { pid, started } of targets) {
    const one = byPid.get(pid);
    if (!one) refused.push({ pid, name: String(pid), reason: "gone" });
    else if (one.started !== started)
      refused.push({ pid, name: name(one), command: one.command, reason: "changed" });
    else {
      add(one, true);
      const below = descendants(processes, pid);
      family += below.length;
      if (tree) for (const child of below) add(child, false);
    }
  }
  const mine = new Set(entries.map(({ pid }) => pid));
  const kept = new Set(rows.filter(({ pid }) => pid === null || !mine.has(pid)).map((r) => r.port));
  const free = [...new Set(entries.flatMap(({ ports }) => ports))]
    .filter((port) => !kept.has(port))
    .sort((a, b) => a - b);
  const stops = entries.length > 0;
  return {
    ...{ entries, refused, free, family, tree, targets },
    phase: /** @type {"review" | "refused"} */ (stops ? "review" : "refused"),
    reason: stops ? undefined : refused[0]?.reason,
  };
}

const HIDDEN = "•••";
const upper = (/** @type {string} */ name) =>
  name
    .replace(/[^A-Za-z0-9]+/g, "_")
    .replace(/^_|_$/g, "")
    .toUpperCase() || "SECRET";

/** The name a masked value stands for, from what comes before it in its word or the one before. */
function nameFor(/** @type {string} */ head, /** @type {string} */ before) {
  const own = /([A-Za-z_][\w.-]*)[=:]$/.exec(head);
  if (own?.[1]) return upper(own[1]);
  if (/:\/\/$/.test(head)) return "CREDENTIALS";
  const option = /^--?([A-Za-z][\w.-]*)$|^([A-Za-z][\w-]*):$/.exec(before);
  return upper(option?.[1] ?? option?.[2] ?? "SECRET");
}

/**
 * A masked command line as a line to type again: each hidden value a `<NAME>` the person fills.
 * @param {string} command
 */
export function lineOf(command) {
  const words = command.split(/(\s+)/);
  let last = "SECRET";
  return words
    .map((word, at) => {
      if (!word.includes(HIDDEN)) return word;
      const before = words[at - 2] ?? "";
      return word.replace(/•••/g, (_, offset) => {
        const head = word.slice(0, offset);
        last = head === "" && before.includes(HIDDEN) ? last : nameFor(head, before);
        return `<${last}>`;
      });
    })
    .join("");
}
