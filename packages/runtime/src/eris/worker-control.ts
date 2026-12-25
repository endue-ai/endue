/** Direct controls share the delegation queue. A replacement retains the original dependency
 * object and grants. No second run starts until the first confirms that it stopped. */
import type { Store } from "../shell/state";
import { erisText } from "./copy";
import type { Queue } from "./delegation-control";
import type { End, Helper, Job } from "./delegation-tasks";
import { haltIntent } from "./halt-intent";
import { followOf } from "./task-follow";
import { taskIntent } from "./task-intent";
import { activeWorker, assigned } from "./task-results";
import { type ErisTask, isOpen } from "./tasks";

const queues = new WeakMap<Store, Queue>();
const revisions = new WeakMap<Job, string>();

export function attachQueue(store: Store, queue: Queue) {
  queues.set(store, queue);
  return () => queues.delete(store);
}

export function clearRevision(job: Job) {
  revisions.delete(job);
}

export function revise(job: Job, end: End, update: Queue["update"]) {
  const task = revisions.get(job);
  if (!task) {
    if (job.stopping && end.state === "done") {
      end.state = "failed";
      end.text = "The worker finished before cancellation was confirmed.";
    }
    return false;
  }
  revisions.delete(job);
  if (end.state !== "stopped") {
    // A late success is stale. Do not let it release dependent work or replay a change.
    end.state = "failed";
    end.text = "The previous run did not confirm cancellation. Check its effects before retrying.";
    return false;
  }
  job.stopping = false;
  job.runId = undefined;
  job.invocation = undefined;
  job.row = { ...job.row, task, state: "queued", text: "", runId: undefined, sessionId: undefined };
  update(job.row.id, job.row);
  return true;
}

async function stop(store: Store, row: Helper) {
  const q = queues.get(store);
  const job = q?.live(row.id);
  if (!q || !job) return false;
  revisions.delete(job);
  if (q.unqueue(job)) return true;
  if (row.source === "endue") {
    // The remote run cannot be cancelled here. Its late success must not release
    // a follow-up on the parent request, even when it has no queued dependants.
    job.stopping = true;
    const blocked = new Set([job]);
    const pending = store.get().helpers.flatMap((h) => q.live(h.id) ?? []);
    for (let size = 0; size < blocked.size; ) {
      size = blocked.size;
      for (const next of pending) if (next.needs.some((dep) => blocked.has(dep))) blocked.add(next);
    }
    for (const next of [...blocked].reverse()) if (next !== job) q.unqueue(next);
    return false;
  }
  if (!job.stopping) await q.halt(job);
  return true;
}

export function stopWorkers(store: Store, tasks: readonly ErisTask[]) {
  // Remove dependants first, before a stopped predecessor can release a handover.
  const rows = assigned(tasks, store.get().helpers)
    .filter(activeWorker)
    .sort((a, b) => Number(b.state === "queued") - Number(a.state === "queued"));
  return Promise.all(rows.map((row) => stop(store, row)));
}

interface Edit {
  n?: number;
  agent?: string;
  index?: number;
  task?: string;
}
const programs: Record<string, string> = {
  코덱스: "codex",
  클로드: "claude",
  codex: "codex",
  claude: "claude",
};
function workerIntent(text: string): Edit | undefined {
  const line = text
    .trim()
    .replace(/^(?:아니|잠깐만?|잠시만)[,\s]+/u, "")
    .replace(/[.!?。！？]+$/u, "");
  const numbered =
    /^(\d+)\s*번(?:의)?\s*(\d+)\s*번째\s*(?:작업)?(?:만|을)?\s*(?:멈춰|중단해|취소해)$/u.exec(line);
  if (numbered) return { n: Number(numbered[1]), index: Number(numbered[2]) };
  const ko =
    /^(?:(\d+)\s*번(?:의)?\s*)?(?:(코덱스|클로드|codex|claude)(?:한테|에게|의|만|는|를)?\s*|([0-9]+)\s*번째\s*)?(?:작업|지시|요청)?(?:을|를|은|는|만)?\s+(.+?)(?:으?로\s*바꿔(?:\s*줘)?|으?로\s*변경해(?:\s*줘)?)$/iu.exec(
      line,
    );
  const en = /^change\s+(?:task\s+(\d+)\s*)?(?:(codex|claude)|worker\s+(\d+))?\s+to\s+(.+)$/iu.exec(
    line,
  );
  const cancel =
    /^(?:(\d+)\s*번\s*)?(코덱스|클로드|codex|claude)(?:의|만|를)?\s*(?:작업(?:만|을)?)?\s*(?:멈춰|중단해|취소해)$/iu.exec(
      line,
    );
  const englishStop = /^(?:stop|cancel)\s+(?:task\s+(\d+)\s+)?(codex|claude)$/iu.exec(line);
  const found = ko ?? en ?? cancel ?? englishStop;
  if (!found || !(found[1] || found[2])) return;
  return {
    n: found[1] ? Number(found[1]) : undefined,
    agent: programs[found[2]?.toLowerCase() ?? ""],
    index: found[3] ? Number(found[3]) : undefined,
    task: found[4]?.trim(),
  };
}

export function steerWorker(store: Store, text: string): Promise<string> | null {
  const edit = workerIntent(text);
  if (!edit) return null;
  const { erisTasks, helpers, lang } = store.get();
  const tasks = erisTasks.filter((t) => isOpen(t) && (edit.n === undefined || t.n === edit.n));
  const matches = assigned(tasks, helpers).filter(
    (r) =>
      activeWorker(r) &&
      (!edit.agent || r.agent === edit.agent) &&
      (edit.index === undefined || r.id === `${r.batch}-${edit.index}`),
  );
  const row = matches[0];
  const unclear = () => Promise.resolve(erisText(lang, "task.identify"));
  if (matches.length !== 1 || !row) return unclear();
  const q = queues.get(store);
  const job = q?.live(row.id);
  if (!q || !job) return unclear();
  const words = edit.task;
  const say = (ok: boolean) => erisText(lang, ok ? "task.requested" : "task.unconfirmed");
  if (words === undefined) return stop(store, row).then(say);
  if (
    !words ||
    [...words].length > 4000 ||
    (job.stopping && !revisions.has(job)) ||
    helpers.some((r) => r.id !== row.id && activeWorker(r) && r.task === words)
  )
    return unclear();
  if (revisions.has(job)) {
    revisions.set(job, words);
    return Promise.resolve(erisText(lang, "task.revising", { name: row.name }));
  }
  if (q.waiting(job)) {
    job.row = { ...job.row, task: words };
    q.update(row.id, { task: words });
    return Promise.resolve(erisText(lang, "task.changed", { name: row.name }));
  }
  // A running write may already have side effects. Never replay it, or an uncancellable remote run.
  if (row.changeFiles || row.source !== "local" || !job.runId || row.state !== "running")
    return stop(store, row).then(() => say(false));
  revisions.set(job, words);
  return q.halt(job).then(() => erisText(lang, "task.revising", { name: row.name }));
}

// Never answer a worker's free-form question with a command directed at a different task.
export function directedLine(text: string) {
  const line = controlLine(text);
  return (
    line === null ||
    !!(workerIntent(line) || taskIntent(line) || followOf(line) || haltIntent(line))
  );
}

const ordinals = "첫 두 세 네 다섯 여섯 일곱 여덟 아홉 열 열한 열두 열세 열네 열다섯 열여섯".split(
  " ",
);

/** Discard an explicitly retracted number before parsing either a stop or a replacement.
 * Without that correction, two numbers require clarification. A worker ordinal within
 * a request ("1번의 3번째 작업") is a single address. */
export function controlLine(text: string): string | null {
  const line = text
    .trim()
    .replace(
      /^(?:(?:아니|잠깐만?|잠시만)[,\s]+)?\d+(?:-\d+)?\s*번\s*(?:말고|아니고)[,\s]*(?=\d+(?:-\d+)?\s*번)/u,
      "",
    )
    .replace(
      /^((?:(?:아니|잠깐만?|잠시만)[,\s]+)?\d+\s*번(?:의)?\s*)((?:열\s*)?[가-힣]+|\d+)\s*번\s*째/u,
      (match, prefix: string, ordinal: string) => {
        const index = Number(ordinal) || ordinals.indexOf(ordinal.replace(/\s/g, "")) + 1;
        return index ? `${prefix}${index}번째` : match;
      },
    );
  const intent = taskIntent(line);
  const worker = workerIntent(line);
  if (!intent && !worker) return line;
  // An unsupported worker command must never fall through to a whole-line stop.
  if (
    !worker &&
    intent?.act === "stop" &&
    /코덱스|클로드|codex|claude|\d+\s*번(?:의)?\s*\S+\s*번\s*째/iu.test(line)
  )
    return null;
  const refs = line.match(
    /\d+-\d+(?:\s*번)?|\d+\s*번(?!\s*째)|(?:첫|두|세|네|다섯)\s*번\s*째|(?:task|number|#)\s*\d+(?:-\d+)?/giu,
  );
  if ((refs?.length ?? 0) > 1 || /\b(?:task|number)\s*\d+\s*(?:and|or|,)\s*\d+/iu.test(line))
    return null;
  return line;
}
