// What a restart, shut-down or log-out an agent asks for would end (ADR 0470): the buffers with
// unsaved changes (desk.buffers.list) and the agent runs still going (desk.runs.list), read when the
// card first shows, so the person sees what they would lose before they approve.

const WORK = new Set(["endue.system.restart", "endue.system.shut-down", "endue.system.log-out"]);
const ACTS = new Set(["restart", "shut-down", "log-out"]);
/** How many cards' lists are kept. */
const KEPT = 32;

/**
 * @typedef {import("@endue-ai/bridge").PermApprovalData} PermApprovalData
 * @typedef {{ buffers: string[], runs: string[] }} Ends
 * @typedef {{ call(method: string, params: any): Promise<any>,
 *   onEvent(listener: (event: any) => void): () => void }} Bridge
 */

/** How long a list waits for its command's answer. */
const WAIT_MS = 3000;

/**
 * Run a desk command and wait for its answer (cmd.answered), or give up after WAIT_MS.
 * @param {Bridge} bridge
 * @param {string} id
 * @param {Record<string, unknown>} args
 */
async function run(bridge, id, args) {
  const scope = { permission: "cmd:invoke", ids: [id] };
  /** @type {(value: unknown) => void} */
  let answer = () => {};
  const answered = new Promise((resolve) => {
    answer = resolve;
  });
  let invocation = "";
  /** @type {any[]} */
  const early = [];
  const off = bridge.onEvent((event) => {
    if (event?.event !== "cmd.answered") return;
    if (invocation === "") early.push(event.data);
    else if (event.data?.invocationId === invocation) answer(event.data);
  });
  try {
    ({ invocationId: invocation } = await bridge.call("cmd.invoke", { id, args, scope }));
    const already = early.find((data) => data?.invocationId === invocation);
    if (already) answer(already);
    const timeout = new Promise((resolve) => setTimeout(() => resolve(undefined), WAIT_MS));
    const data = /** @type {any} */ (await Promise.race([answered, timeout]));
    return data?.ok ? data.result : undefined;
  } finally {
    off();
  }
}

/** Whether the waiting call ends the person's work. @param {PermApprovalData} data */
export const endsWork = (data) =>
  (data.action === "cmd.invoke" && WORK.has(data.target)) ||
  (data.action === "system.act" && ACTS.has(data.target));

/** @param {unknown} value @returns {any[]} */
const list = (value) => (Array.isArray(value) ? value : []);

/**
 * The lists of what would end, by approval; `changed` hears when one has been read.
 * @param {Bridge} bridge
 * @param {() => void} changed
 */
export function createEnds(bridge, changed) {
  /** @type {Map<string, Ends | null>} */
  const known = new Map();
  /** @param {string} id */
  async function load(id) {
    const [buffers, runs] = await Promise.all([
      run(bridge, "desk.buffers.list", {}).catch(() => []),
      run(bridge, "desk.runs.list", { state: "running" }).catch(() => ({})),
    ]);
    known.set(id, {
      buffers: list(buffers)
        .filter((b) => b?.modified === true)
        .map((b) => String(b.name ?? b.id)),
      runs: list(/** @type {any} */ (runs)?.runs)
        .filter((r) => r?.state === "running")
        .map((r) => String(r.title ?? r.id)),
    });
    if (known.size > KEPT) known.delete(/** @type {string} */ (known.keys().next().value));
    changed();
  }
  return {
    /** What `data` would end, once read; undefined while reading or when it ends nothing. */
    of(/** @type {PermApprovalData} */ data) {
      if (!endsWork(data)) return undefined;
      if (!known.has(data.approvalId)) {
        known.set(data.approvalId, null);
        void load(data.approvalId);
      }
      return known.get(data.approvalId) ?? undefined;
    },
  };
}

/**
 * The card's lines for what would end.
 * @param {Ends} ends
 * @param {(id: string, params?: Record<string, string | number>) => string} t
 */
export function endsLines(ends, t) {
  const lines = [];
  if (ends.buffers.length)
    lines.push(t("approval.ends.unsaved", { names: ends.buffers.join(", ") }));
  if (ends.runs.length) lines.push(t("approval.ends.runs", { names: ends.runs.join(", ") }));
  if (lines.length === 0) lines.push(t("approval.ends.nothing"));
  return lines;
}
