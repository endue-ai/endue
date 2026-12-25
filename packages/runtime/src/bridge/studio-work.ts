/** In-memory signed-in work gateway for the browser desk. Every account and space owns its records. */
import type {
  StudioWorkAttentionRow as Attention,
  StudioWorkRunBrief as Brief,
  StudioWorkItemDetail as Item,
  StudioWorkResultDetail as ResultDetail,
} from "@endue-ai/bridge";
import { StubError } from "@endue-ai/bridge";
import type { WorkClient } from "../surface/space-work/types";

const copy = <T>(value: T) => structuredClone(value);
function missing(): never {
  throw new StubError("not_found", "This resource is unavailable.");
}
function check(valid: boolean) {
  if (!valid) throw new StubError("already_exists", "The record changed. Read it again.");
}
const now = () => new Date().toISOString();
function item(space: string, id: string, title: string): Item {
  return {
    pending_change: false,
    item: {
      id,
      space_id: space,
      title,
      revision: 1,
      display_status: "in_progress",
      open_attention_count: 0,
      latest_run: {
        id: `run_${id}`,
        status: "running",
        revision: 1,
        pause_requested: false,
        cancel_requested: false,
        pattern: "single",
      },
    },
    request: {
      goal: title,
      deliverables: [{ key: "output", kind: "document" }],
      acceptance_criteria: [],
    },
    results: [],
    attention_items: [],
  };
}
function initial(space: string) {
  const first = item(space, "wi_review", "Review the release");
  const question: Attention = {
    id: "att_review",
    space_id: space,
    work_item_id: first.item.id,
    kind: "input_needed",
    reason: "missing_input",
    state: "open",
    revision: 1,
    detail: { question: "Which release?" },
    options: [{ key: "answer", requires_input: true }],
  };
  first.item.open_attention_count = 1;
  first.attention_items = [question];
  const version = {
    id: "v_initial",
    result_id: "wr_report",
    version_no: 1,
    artifact_id: "art_initial",
    created_at: now(),
  };
  const record: ResultDetail = {
    result: {
      id: "wr_report",
      space_id: space,
      work_item_id: first.item.id,
      title: "Release report",
      kind: "report",
      revision: 1,
      latest_version: version,
    },
    versions: [version],
  };
  first.results = [record.result];
  return {
    items: [first],
    results: [record],
    attention: [question],
    keys: new Map<string, string>(),
    runs: new Map<string, { item: string; brief: Brief }>(),
    audit: [] as { id: string; at: string; action: string; actor: { kind: string } }[],
  };
}
type Table = ReturnType<typeof initial>;
function audit(t: Table, action: string) {
  t.audit.unshift({ id: crypto.randomUUID(), at: now(), action, actor: { kind: "user" } });
}
function page<T>(rows: T[], page: number, limit: number) {
  return copy({
    items: rows.slice((page - 1) * limit, page * limit),
    pagination: { page, limit, total: rows.length, has_next_page: page * limit < rows.length },
  });
}
const terminal = (s: string) => ["succeeded", "partial_failed", "failed", "canceled"].includes(s);
export function fixtureWork(
  auth: (id: string) => Promise<void>,
  account = () => "fixture",
): WorkClient {
  const tables = new Map<string, Table>();
  async function table(space: string) {
    const user = account();
    await auth(space);
    if (account() !== user) missing();
    const key = JSON.stringify([user, space]);
    let t = tables.get(key);
    if (!t) {
      t = initial(space);
      tables.set(key, t);
      for (const i of t.items) remember(t, i);
    }
    return t;
  }
  function remember(t: Table, i: Item) {
    const b = i.item.latest_run;
    if (b) t.runs.set(b.id, { item: i.item.id, brief: b });
  }
  const findItem = (t: Table, id: string) => t.items.find((i) => i.item.id === id) ?? missing();
  const findResult = (t: Table, id: string) =>
    t.results.find((r) => r.result.id === id) ?? missing();
  function select(t: Table, id: string, revision: number, version?: string) {
    const r = findResult(t, id);
    check(r.result.revision === revision);
    if (version && !r.versions.some((v) => v.id === version)) missing();
    if (version) r.result.accepted_version_id = version;
    else delete r.result.accepted_version_id;
    r.result.revision++;
    audit(t, "result.accept");
    return copy(r.result);
  }
  return {
    async access(s) {
      await table(s);
      return {
        create: true,
        run: true,
        update: true,
        cancel: true,
        submit: true,
        accept: true,
        audit: true,
        cost: true,
      };
    },
    async list(s, q) {
      const t = await table(s);
      const rows = t.items
        .map((i) => i.item)
        .filter(
          (i) =>
            (q.status === "all" || !terminal(i.latest_run?.status ?? "")) &&
            (q.rooms !== "none" || !i.room_id),
        );
      return page(rows, q.page, q.limit);
    },
    async get(s, { itemId }) {
      return copy(findItem(await table(s), itemId));
    },
    async create(s, p) {
      const t = await table(s);
      const key = `create/${p.requestId}`;
      const prior = t.keys.get(key);
      if (prior) return copy(findItem(t, prior));
      const i = item(s, crypto.randomUUID(), p.title || p.goal);
      i.request.goal = p.goal;
      i.request.deliverables = [{ key: "output", kind: p.kind }];
      t.items.unshift(i);
      remember(t, i);
      t.keys.set(key, i.item.id);
      audit(t, "work.create");
      return copy(i);
    },
    async start(s, p) {
      const t = await table(s);
      const i = findItem(t, p.itemId);
      const key = `${p.itemId}/${p.requestId}`;
      if (!t.keys.has(key)) {
        i.item.latest_run = {
          id: crypto.randomUUID(),
          revision: 1,
          status: "queued",
          pause_requested: false,
          cancel_requested: false,
        };
        i.item.display_status = "queued";
        i.item.revision++;
        remember(t, i);
        t.keys.set(key, i.item.id);
        audit(t, "work.run");
      }
      return copy(i);
    },
    async run(s, { runId }) {
      const r = (await table(s)).runs.get(runId) ?? missing();
      return {
        id: runId,
        work_item_id: r.item,
        space_id: s,
        pattern: r.brief.pattern ?? "single",
        status: r.brief.status,
        revision: r.brief.revision,
        tasks: [],
      };
    },
    async command(s, p) {
      const t = await table(s);
      const r = t.runs.get(p.runId) ?? missing();
      check(p.revision === r.brief.revision && !terminal(r.brief.status));
      const i = findItem(t, r.item);
      r.brief.status =
        p.command === "pause"
          ? "paused"
          : p.command === "cancel"
            ? "canceled"
            : p.command === "conclude"
              ? "succeeded"
              : "running";
      r.brief.revision++;
      i.item.display_status =
        { paused: "paused", canceled: "stopped", succeeded: "done", running: "in_progress" }[
          r.brief.status
        ] ?? r.brief.status;
      audit(t, `run.${p.command}`);
      return copy(r.brief);
    },
    async cost(s, { runId }) {
      if (!(await table(s)).runs.has(runId)) missing();
      return { run_id: runId, state: "available", settled_credits: 0, active_attempts: false };
    },
    async history(s, { itemId }) {
      const t = await table(s);
      const runCount = [...t.runs.values()].filter((run) => run.item === itemId).length;
      return {
        summary: {
          run_count: runCount,
          active_ms: 1250 * runCount,
          tokens: { total: 48 * runCount, prompt: 32 * runCount, completion: 16 * runCount },
        },
        cost_visible: true,
        truncated: false,
        runs: [...t.runs.values()]
          .filter((r) => r.item === itemId)
          .map((r, i) => ({
            id: r.brief.id,
            work_item_id: itemId,
            sequence: i + 1,
            status: r.brief.status,
            created_at: now(),
            cost: { state: "available", settled_credits: 0 },
          }))
          .reverse(),
      };
    },
    async attention(s, { state }) {
      return { items: copy((await table(s)).attention.filter((a) => a.state === state)) };
    },
    async resolve(s, p) {
      const t = await table(s);
      const a = t.attention.find((a) => a.id === p.attentionId) ?? missing();
      check(
        a.state === "open" &&
          a.revision === p.revision &&
          a.options.some((o) => o.key === p.optionKey && (!o.requires_input || !!p.input?.trim())),
      );
      a.state = "resolved";
      a.revision++;
      if (a.work_item_id) findItem(t, a.work_item_id).item.open_attention_count--;
      audit(t, "attention.resolve");
      return copy(a);
    },
    async results(s, p) {
      return page(
        (await table(s)).results
          .map((r) => r.result)
          .filter((r) => !p.roomId || p.roomId === r.room_id),
        p.page,
        p.limit,
      );
    },
    async result(s, { resultId }) {
      return copy(findResult(await table(s), resultId));
    },
    async version(s, p) {
      const t = await table(s);
      const r = findResult(t, p.resultId);
      const key = `${p.resultId}/${p.requestId}`;
      const prev = r.versions.find((v) => v.id === t.keys.get(key));
      if (prev) return copy(prev);
      if (!r.versions.some((v) => v.id === p.baseVersionId)) missing();
      const v = {
        id: crypto.randomUUID(),
        result_id: p.resultId,
        version_no: r.versions.length + 1,
        artifact_id: p.artifactId,
        base_version_id: p.baseVersionId,
        created_at: now(),
      };
      r.versions.push(v);
      r.result.latest_version = v;
      r.result.revision++;
      t.keys.set(key, v.id);
      audit(t, "result.submit");
      return copy(v);
    },
    async accept(s, p) {
      return select(await table(s), p.resultId, p.revision, p.versionId);
    },
    async clear(s, p) {
      return select(await table(s), p.resultId, p.revision);
    },
    async analytics(s, { days }) {
      const t = await table(s);
      const totals = { runs: t.runs.size, runs_succeeded: 0, runs_failed: 0, messages: 0 };
      return {
        range: { days, from: new Date(Date.now() - days * 86400000).toISOString(), to: now() },
        totals,
        previous: { runs: 0, runs_succeeded: 0, runs_failed: 0, messages: 0 },
        daily: [
          { date: now().slice(0, 10), runs: t.runs.size, user_messages: 0, agent_messages: 0 },
        ],
      };
    },
    async audit(s, { cursor, limit }) {
      const t = await table(s);
      const offset = Number(cursor) || 0;
      const entries = copy(t.audit.slice(offset, offset + limit));
      return {
        entries,
        ...(offset + limit < t.audit.length && { next_cursor: String(offset + limit) }),
      };
    },
  };
}
