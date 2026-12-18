/**
 * What the task panel says of one of her tasks (ADR 0758), from what the task keeps
 * (`eris/tasks.ts`): the one line under its request (what it does or waits for now, or how it
 * ended), how far along it is, a sentence per place it went (as her card says them), the work it
 * handed to other agents with the session each continues (ADR 0763) and how a task is grouped. Pure: `task-row.ts` draws it.
 */
import type { Language } from "@endue-ai/bridge";
import { erisText } from "../eris/copy";
import { type Helper, helperLabel } from "../eris/delegation";
import { type Standing, shownOf, standing } from "../eris/progress";
import { linesIn } from "../eris/task-lines";
import { type ErisTask, isOpen } from "../eris/tasks";
import type { Row } from "../eris/turn-model";
import type { CopyKey } from "./copy";

export type Tr = (key: CopyKey, vars?: Record<string, string | number>) => string;

/** A task with no call yet says it is starting this long, then that it thinks. */
export const STARTING_MS = 3000;

export interface Summary {
  text: string;
  /** Warning: it waits for the person; danger: it failed. */
  tone?: "warning" | "danger";
  /** An agent is at it: the star leads the line. */
  working?: boolean;
}

export const busy = (h: Pick<Helper, "state">) => h.state === "queued" || h.state === "running";
const over = (h: Pick<Helper, "state">) => !busy(h) && h.state !== "needs_input";
/** Handed work that waits for the person: their yes on its baton or to change files (JN-04), or
 * their answer in its conversation. Its task is listed with what waits for the person. */
export const asksPerson = (h: Pick<Helper, "state" | "waiting">) =>
  (busy(h) && (h.waiting === "baton" || h.waiting === "approval")) || h.state === "needs_input";

/** The work `t` handed to other agents, as the store has it now: each task with what follows it
 * right after it, a follow-up or work handed over from it (ADR 0764). */
export function handedOf(t: ErisTask, helpers: readonly Helper[]): Helper[] {
  const batches = t.batches;
  if (!batches?.length) return [];
  const out: Helper[] = [];
  const add = (row: Helper) => {
    if (out.includes(row)) return;
    out.push(row);
    // The store lists newest first; what follows a task comes in the order it was given.
    for (const next of helpers.filter((h) => h.follows?.task === row.id).reverse()) add(next);
  };
  for (const row of helpers.filter((h) => batches.includes(h.batch))) add(row);
  return out;
}

const DAY = 24 * 60 * 60 * 1000;
const dayOf = (ms: number) => {
  const d = new Date(ms);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
};

/** When a session was last active, as the panel says it: "22:40", "yesterday 22:40", "Dec 12 22:40". */
export function sessionWhen(lang: Language, tr: Tr, at: number, now: number): string {
  const time = new Intl.DateTimeFormat(lang, { hour: "numeric", minute: "2-digit" }).format(at);
  const days = Math.round((dayOf(now) - dayOf(at)) / DAY);
  if (days <= 0) return time;
  if (days === 1) return tr("taskWhenYesterday", { time });
  const date = new Intl.DateTimeFormat(lang, { month: "short", day: "numeric" }).format(at);
  return `${date} ${time}`;
}

/** The session a handed task continues, as its row says it (ADR 0763); its title on hover. */
export function sessionLine(
  lang: Language,
  tr: Tr,
  r: Pick<Helper, "session" | "sessionAt" | "sessionTitle">,
  now: number,
): { text: string; title?: string } | undefined {
  if (!r.session) return undefined;
  const at = r.sessionAt ? Date.parse(r.sessionAt) : Number.NaN;
  const text = Number.isFinite(at)
    ? tr("taskSession", { when: sessionWhen(lang, tr, at, now) })
    : tr("taskSessionPlain");
  return { text, ...(r.sessionTitle ? { title: r.sessionTitle } : {}) };
}

/** Where `row` is, by name, with the title of its latest call. */
export const whoOf = (row: Pick<Row, "name" | "title">) =>
  row.title && row.title !== row.name ? `${row.name} · ${row.title}` : row.name;

/** How far along: her plan's count, else how much of the handed work ended. */
export function standingOf(t: ErisTask, handed: readonly Helper[]): Standing {
  const at = t.steps?.findLast((r) => r.state === "working")?.name;
  return standing({
    ...(t.plan ? { plan: t.plan } : {}),
    ...(handed.length
      ? { handed: { over: handed.filter(over).length, total: handed.length } }
      : {}),
    ...(at ? { at } : {}),
  });
}

/** A row's sentence, as her card says it (`turn-card.ts`). */
export function stepSentence(lang: Language, row: Row): string {
  const title = row.title ?? row.name;
  const times = row.calls > 1 ? ` · ${erisText(lang, "turn.times", { n: row.calls })}` : "";
  switch (row.state) {
    case "waiting":
      return erisText(lang, "turn.waiting");
    case "needs":
      return `${title} · ${erisText(lang, "turn.needs")}`;
    case "failed":
      return row.message
        ? erisText(lang, "turn.failed", { title, message: row.message })
        : erisText(lang, "turn.failedPlain", { title });
    case "stopped":
      return erisText(lang, "turn.stopped");
    case "sent":
      return `${title} · ${erisText(lang, "turn.sent")}`;
    case "done": {
      const took = row.took ?? 0;
      const s = (took / 1000).toFixed(1);
      return took < 100
        ? `${title}${times}`
        : `${title}${times} · ${erisText(lang, "turn.took", { s })}`;
    }
    default:
      return `${title}${times}`;
  }
}

/** The one line under a task's request. */
export function summaryOf(
  lang: Language,
  tr: Tr,
  t: ErisTask,
  handed: readonly Helper[],
  now: number,
): Summary {
  if (t.state === "waiting") {
    const row = t.steps?.find((r) => r.state === "needs");
    return {
      text: row ? tr("taskNeeds", { what: whoOf(row) }) : tr("taskWaiting"),
      tone: "warning",
    };
  }
  if (t.state === "failed") {
    const row = t.steps?.findLast((r) => r.state === "failed");
    return { text: row ? stepSentence(lang, row) : tr("taskFailed"), tone: "danger" };
  }
  const running = handed.filter(busy);
  // Handed work that waits for the person says so, before how far along it is (JN-04).
  const asks = handed.find(asksPerson);
  if (asks) return { text: `${asks.name} · ${erisText(lang, helperLabel(asks))}`, tone: "warning" };
  if (t.state !== "running" && running.length === 0)
    return { text: t.state === "done" ? (t.answer ?? tr("taskDone")) : tr("taskStopped") };
  const at = t.steps?.findLast((r) => r.state === "working");
  if (t.plan?.total) return { text: shownOf(lang, standingOf(t, handed), true), working: true };
  if (t.plan?.step) return { text: t.plan.step, working: true };
  if (at) return { text: whoOf(at), working: true };
  if (running.length) {
    const vars = { over: handed.filter(over).length, total: handed.length };
    return { text: erisText(lang, "progress.handed", vars), working: true };
  }
  if (t.answering) return { text: tr("taskAnswering"), working: true };
  if (t.calls > 0 && t.now) return { text: t.now, working: true };
  return {
    text: tr(now - t.startedAt < STARTING_MS ? "taskStarting" : "taskThinking"),
    working: true,
  };
}

/** What a task says of how it was asked and how much it did. */
export function metaOf(tr: Tr, t: ErisTask): string {
  const asked = tr(t.spoken ? "taskSpoken" : "taskTyped");
  return t.calls > 0 ? `${asked} · ${tr("taskCalls", { n: t.calls })}` : asked;
}

export type Group = "waiting" | "running" | "handed" | "ended";

/** Where a task is listed: with what waits for the person when it or its handed work does, and an
 * ended one whose handed work still runs with the handed work. */
export function groupOf(t: ErisTask, helpers: readonly Helper[]): Group {
  if (t.state === "waiting") return "waiting";
  const handed = handedOf(t, helpers);
  if (handed.some(asksPerson)) return "waiting";
  if (isOpen(t)) return "running";
  return handed.some(busy) ? "handed" : "ended";
}

/**
 * How much of her work waits for the person and how much is at work, as the task panel counts it:
 * each line of work once (ADR 0779), with the handed work no listed task holds.
 */
export function herWork(
  tasks: readonly ErisTask[],
  helpers: readonly Helper[],
): { waiting: number; working: number } {
  const lines = linesIn(tasks).map((l) => lineGroupOf(l, helpers));
  const listed = new Set(tasks.flatMap((t) => handedOf(t, helpers)).map((r) => r.id));
  const loose = helpers.filter((r) => busy(r) && !listed.has(r.id)).length;
  const count = (g: Group) => lines.filter((at) => at === g).length;
  return { waiting: count("waiting"), working: count("running") + count("handed") + loose };
}

/** Where a line of work is listed (ADR 0779): where its most pressing task would be. */
export function lineGroupOf(line: readonly ErisTask[], helpers: readonly Helper[]): Group {
  const groups = new Set(line.map((t) => groupOf(t, helpers)));
  const order: Group[] = ["waiting", "running", "handed"];
  return order.find((g) => groups.has(g)) ?? "ended";
}

/** How long a task's time on the right counts, and the word under it: how long it has been at it
 * or waited, how long since it handed its work off, or how long it took. */
export function timeOf(
  t: ErisTask,
  group: Group,
  now: number,
): { ms: number; word: Extract<CopyKey, `task${string}For` | "taskTook"> } {
  const since = isOpen(t) ? t.startedAt : (t.endedAt ?? t.startedAt);
  if (group === "waiting") return { ms: now - since, word: "taskWaitingFor" };
  if (group === "running") return { ms: now - t.startedAt, word: "taskWorkingFor" };
  if (group === "handed") return { ms: now - since, word: "taskHandedFor" };
  return { ms: (t.endedAt ?? now) - t.startedAt, word: "taskTook" };
}

/** A wall-clock time as the panel's time line shows it: "15:09". */
export const clockOf = (lang: Language, at: number) =>
  new Intl.DateTimeFormat(lang, { hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(
    at,
  );
