/**
 * How far along Eris is (JV-25, ADR 0672): what is known of a task of hers now (the plan the brain
 * gave with `desk.eris.progress`, the work she handed to other agents, where her card says she is),
 * as a count and a percentage when the steps are known and as words when they are not; the one
 * short line it comes to at a milestone; when such a line is due (past `AFTER_MS`, at most once per
 * interval, never the same milestone or line twice); and her answer to "how far along?". Pure: the
 * desk feeds it (`progress-mount.ts`).
 */
import type { Language } from "@endue-ai/bridge";
import { erisText } from "./copy";

/** The brain's tool that tells its plan; its calls are not rows of her card. */
export const PROGRESS_COMMAND = "desk.eris.progress";
/** A task runs this long before its first progress line. */
export const AFTER_MS = 8000;
/** The longest step words kept. */
const STEP_MAX = 80;

/** What the brain says of its plan: how many steps, how many are done, the step now in words. */
export interface Plan {
  total?: number;
  done?: number;
  step?: string;
}

/** What is known of a task now. */
export interface Facts {
  plan?: Plan;
  /** The work it handed to other agents: how many tasks ended, of how many. */
  handed?: { over: number; total: number };
  /** What her card says she is at now: an app, a window or an agent, by name. */
  at?: string;
}

/** How far along, as her card and HUD show it. */
export interface Standing {
  done?: number;
  total?: number;
  percent?: number;
  step?: string;
}

export type Milestone =
  | { kind: "of"; n: number; total: number; step?: string }
  | { kind: "almost" }
  | { kind: "handed"; over: number; total: number }
  | { kind: "step"; step: string }
  | { kind: "at"; name: string }
  | { kind: "still" };

const whole = (n: unknown): number | undefined =>
  typeof n === "number" && Number.isFinite(n) ? Math.max(0, Math.floor(n)) : undefined;

/** A plan as the brain gave it, made safe: whole counts, done within total, short step words. */
export function planOf(args: unknown): Plan {
  const raw = (args ?? {}) as Record<string, unknown>;
  const total = whole(raw.total);
  const done = whole(raw.done);
  const step = typeof raw.step === "string" ? raw.step.replace(/\s+/g, " ").trim() : "";
  const plan: Plan = {};
  if (total) plan.total = Math.min(total, 100);
  if (done !== undefined) plan.done = plan.total ? Math.min(done, plan.total) : done;
  if (step) plan.step = step.length > STEP_MAX ? `${step.slice(0, STEP_MAX - 1)}…` : step;
  return plan;
}

/** A newer word of the plan over the older: what it leaves out stays. */
export function mergePlan(was: Plan | undefined, now: Plan): Plan {
  const plan = { ...was, ...now };
  if (plan.total && plan.done !== undefined) plan.done = Math.min(plan.done, plan.total);
  return plan;
}

const percentOf = (done: number, total: number) => Math.round((done / total) * 100);

export function standing(facts: Facts): Standing {
  const { plan, handed } = facts;
  const step = plan?.step ?? facts.at;
  const out: Standing = step ? { step } : {};
  const total = plan?.total ?? (handed?.total ? handed.total : undefined);
  if (!total) return out;
  const done = Math.min(plan?.total ? (plan.done ?? 0) : (handed?.over ?? 0), total);
  return { ...out, done, total, percent: percentOf(done, total) };
}

export function milestoneOf(facts: Facts): Milestone {
  const { plan, handed } = facts;
  if (plan?.total && plan.total >= 2) {
    const done = Math.min(plan.done ?? 0, plan.total);
    if (done >= plan.total || (plan.total >= 3 && done === plan.total - 1))
      return { kind: "almost" };
    return {
      kind: "of",
      n: done + 1,
      total: plan.total,
      ...(plan.step ? { step: plan.step } : {}),
    };
  }
  if (plan?.step) return { kind: "step", step: plan.step };
  if (handed?.total) {
    if (handed.over >= handed.total) return { kind: "almost" };
    return { kind: "handed", over: handed.over, total: handed.total };
  }
  if (facts.at) return { kind: "at", name: facts.at };
  return { kind: "still" };
}

/** What makes two milestones one: a line is said once per milestone. */
export function keyOf(m: Milestone): string {
  switch (m.kind) {
    case "of":
      return `of:${m.n}/${m.total}`;
    case "handed":
      return `handed:${m.over}/${m.total}`;
    case "step":
      return `step:${m.step}`;
    case "at":
      return `at:${m.name}`;
    default:
      return m.kind;
  }
}

/** The one short line a milestone comes to. */
export function lineOf(lang: Language, m: Milestone): string {
  switch (m.kind) {
    case "of":
      return m.step
        ? erisText(lang, "progress.ofStep", { n: m.n, total: m.total, step: m.step })
        : erisText(lang, "progress.of", { n: m.n, total: m.total });
    case "almost":
      return erisText(lang, "progress.almost");
    case "handed":
      return erisText(lang, "progress.handed", { over: m.over, total: m.total });
    case "step":
      return erisText(lang, "progress.step", { step: m.step });
    case "at":
      return erisText(lang, "progress.at", { name: m.name });
    default:
      return erisText(lang, "progress.still");
  }
}

/** The words her card's working line and the HUD show for `s`; nothing when only `at` is known. */
export function shownOf(lang: Language, s: Standing, percent: boolean, at?: string): string {
  const step = s.step && s.step !== at ? s.step : "";
  if (s.total === undefined || s.done === undefined) return step;
  const count = erisText(lang, "progress.count", { done: s.done, total: s.total });
  return [count, percent ? `${s.percent ?? 0}%` : "", step].filter(Boolean).join(" · ");
}

/** Her answer to "how far along?" while a task runs. */
export function answerOf(lang: Language, facts: Facts, seconds: number): string {
  const s = standing(facts);
  const parts: string[] = [];
  if (s.total !== undefined && s.done !== undefined)
    parts.push(
      erisText(lang, "progress.answerCount", {
        done: s.done,
        total: s.total,
        percent: s.percent ?? 0,
      }),
    );
  const m = milestoneOf(facts);
  if (m.kind === "step" || m.kind === "at" || (m.kind === "of" && m.step) || parts.length === 0)
    parts.push(lineOf(lang, m.kind === "of" && m.step ? { kind: "step", step: m.step } : m));
  parts.push(erisText(lang, "progress.answerTime", { s: Math.max(0, Math.round(seconds)) }));
  return parts.join(" ");
}

/** When a task's next progress line is due: past `AFTER_MS`, once per interval, never twice. */
export class Pacer {
  #at = Number.NEGATIVE_INFINITY;
  #key = "";
  readonly #lines = new Set<string>();

  constructor(readonly started: number) {}

  due(now: number, m: Milestone, line: string, everyMs: number): boolean {
    if (now - this.started < AFTER_MS || now - this.#at < everyMs) return false;
    return keyOf(m) !== this.#key && !this.#lines.has(line);
  }

  /** Something else was said at `now`: the next line waits an interval from it. */
  rest(now: number): void {
    this.#at = Math.max(this.#at, now);
  }

  said(now: number, m: Milestone, line: string): void {
    this.#at = now;
    this.#key = keyOf(m);
    this.#lines.add(line);
  }
}

/** Words that ask how far along she is, in the desk's six languages. */
const ASKS = [
  /어디까지|얼마나\s*(했|됐|남)|진행\s*(상황|상태|률|도)|몇\s*퍼/,
  /\bhow far\b|\bprogress\b|\bhow much (is )?left\b|\bhow('s| is) it going\b/i,
  /どこまで|進み具合|進捗/,
  /进度|到哪|做到哪/,
  /\boù en es-tu\b|\boù en est\b|\bavancement\b/i,
  /\bwie weit\b|\bfortschritt\b/i,
];
/** A line longer than this is a request of its own, not the question; a wide character counts 2. */
const ASK_MAX = 40;
const WIDE = /[\u1100-\u11ff\u3040-\u30ff\u3130-\u318f\u3400-\u9fff\uac00-\ud7a3]/g;

/** Whether `text` asks how far along she is. */
export function asksProgress(text: string): boolean {
  const line = text.trim();
  const length = line.length + (line.match(WIDE)?.length ?? 0);
  return line.length > 0 && length <= ASK_MAX && ASKS.some((re) => re.test(line));
}
