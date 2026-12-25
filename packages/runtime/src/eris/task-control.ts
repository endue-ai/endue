/**
 * The person's word on one of her running tasks (ADR 0728), typed or heard: `task-intent.ts` reads
 * it, this finds the task among the open ones and stops it (`brain.stop`) or says how it stands.
 * The task panel's buttons do the same through `stopTask`. A line that names no open task is a
 * line for her as before; one that names several gets a question back with their numbers. A line
 * of work (ADR 0779) shares its number: "1번" names the line, its stop stops every task in it, and
 * how it stands is how its running task stands. A part of a request she split (ADR 0781) is named
 * "2-1" and stops alone; the others go on, and their sum says it was stopped.
 */
import type { ShellCtx } from "../shell/context";
import { erisText } from "./copy";
import { haltIntent } from "./halt-intent";
import { handsOff, onComputer } from "./hands-off";
import { afterWork } from "./task-completion";
import { type TaskTarget, taskIntent } from "./task-intent";
import { lineOf, partLabel, runningOf, tasksOf } from "./task-lines";
import { activeWorker, assigned } from "./task-results";
import { stopHeld } from "./task-split";
import { type ErisTask, isOpen } from "./tasks";
import { controlLine, steerWorker, stopWorkers } from "./worker-control";

type Ctx = Pick<ShellCtx, "store" | "bridge">;

/** The open tasks a target names, one per line of work: the task of the line that runs now. */
export function named(tasks: readonly ErisTask[], target: TaskTarget): ErisTask[] {
  const open = tasks.filter(isOpen);
  const found = (() => {
    // A part is named alone: "2-1" (ADR 0781).
    if ("n" in target && target.part)
      return open.filter((t) => t.n === target.n && t.part?.i === target.part);
    if ("n" in target) return open.filter((t) => t.n === target.n);
    if ("last" in target) {
      const newest = open.reduce<ErisTask | undefined>(
        (a, t) => (!a || t.startedAt >= a.startedAt ? t : a),
        undefined,
      );
      return newest ? [newest] : [];
    }
    const words = target.words.map((w) => w.toLowerCase());
    return open.filter((t) => words.some((w) => t.line.toLowerCase().includes(w)));
  })();
  if (found.length === 1 && found[0]?.part) return found;
  const lines = [...new Set(found.map(lineOf))];
  return lines.flatMap((line) => runningOf(tasks, line) ?? []);
}

/**
 * Stop `tasks`: the core stops their turns, those still waiting their turn among them, and a sum
 * that waits for its parts ends here. True when any was stopped.
 */
async function stopAll(ctx: Ctx, tasks: readonly ErisTask[]): Promise<boolean> {
  const open = tasks.filter(isOpen);
  const held = open.filter((t) => !t.turnId && stopHeld(ctx.store, t.key)).length > 0;
  const workers = stopWorkers(ctx.store, open);
  const turns = open.flatMap((t) => (t.delegated ? [] : (t.turnId ?? [])));
  const stopped = await Promise.all(
    turns.map((turn) => ctx.bridge.brain.stop?.(turn).catch(() => false) ?? false),
  );
  const requested = await workers;
  return requested.length ? requested.every(Boolean) : held || stopped.some(Boolean);
}

/**
 * Stop task `key`, and the tasks after it in its line (ADR 0779); a part of a split request
 * (ADR 0781) stops alone. False when there was nothing to stop.
 */
export function stopTask(ctx: Ctx, key: number): Promise<boolean> {
  const tasks = ctx.store.get().erisTasks;
  const task = tasks.find((t) => t.key === key);
  if (!task) return Promise.resolve(false);
  if (task.part) return stopAll(ctx, [task]);
  // A first task that split and ended stops what is still open after it: its parts, its sum.
  return stopAll(
    ctx,
    tasksOf(tasks, lineOf(task)).filter((t) => t.key >= key),
  );
}

/** Stop every open task of the line `line`. */
export const stopLine = (ctx: Ctx, line: number): Promise<boolean> =>
  stopAll(ctx, tasksOf(ctx.store.get().erisTasks, line));

/**
 * "Don't take my mouse" (ADR 1015): what she does on the computer stops at once, and the other tasks
 * go on. Null while she does nothing there.
 */
function leaveHands(ctx: Ctx): Promise<string> | null {
  const { erisTasks, lang } = ctx.store.get();
  const hers = onComputer(erisTasks);
  if (hers.length === 0) return null;
  return stopAll(ctx, hers).then((stopped) =>
    erisText(lang, stopped ? "task.handsOff" : "task.unconfirmed"),
  );
}

const short = (line: string) => (line.length > 40 ? `${line.slice(0, 39)}…` : line);

/** How a task stands, in her words. */
export function standing(lang: ReturnType<Ctx["store"]["get"]>["lang"], task: ErisTask): string {
  const vars = { n: task.n, line: short(task.line) };
  if (task.state === "waiting") return erisText(lang, "task.waiting", vars);
  if (!task.now) return erisText(lang, "task.started", vars);
  return erisText(lang, "task.working", { ...vars, now: task.now });
}

/**
 * The person's line about one of her tasks, done: her line back. Null when the line is not about
 * an open task, so it goes on to her as any line.
 */
export function controlTask(ctx: Ctx, input: string): Promise<string> | null {
  if (haltIntent(input)) return null;
  const hands = handsOff(input) ? leaveHands(ctx) : null;
  if (hands) return hands;
  const text = controlLine(input);
  if (text === null) return Promise.resolve(erisText(ctx.store.get().lang, "task.identify"));
  const change = afterWork(ctx.store, text) ?? steerWorker(ctx.store, text);
  if (change) return change;
  const s = ctx.store.get();
  if (
    /^(?:(?:아니|잠깐만?|잠시만)[,\s]+)?(?:아니|잠깐만?|잠시만|그만|멈춰|그만해|스톱|stop|wait|cancel)[.?!]*$/iu.test(
      text.trim(),
    )
  ) {
    const open = s.erisTasks.filter(isOpen);
    if (!open.length) return null;
    if (
      new Set(open.map(lineOf)).size !== 1 ||
      open.filter((t) => t.part).length > 1 ||
      assigned(open, s.helpers).filter(activeWorker).length > 1
    )
      return Promise.resolve(erisText(s.lang, "task.identify"));
    return controlTask(ctx, `${open[0]?.n}번 멈춰`);
  }
  const intent = taskIntent(text);
  if (!intent) return null;
  const found = named(s.erisTasks, intent.target);
  if (found.length === 0)
    return "n" in intent.target && s.erisTasks.some(isOpen)
      ? Promise.resolve(erisText(s.lang, "task.identify"))
      : null;
  const lang = s.lang;
  if (found.length > 1) {
    const list = found
      .map((t) => erisText(lang, "task.item", { n: t.n, line: short(t.line) }))
      .join(", ");
    return Promise.resolve(erisText(lang, "task.which", { list }));
  }
  const task = found[0] as ErisTask;
  if (intent.act === "status") return Promise.resolve(standing(lang, task));
  // "2-1 멈춰" stops the part alone; "2번 멈춰" the whole line, as its first task says it.
  const part = "n" in intent.target && intent.target.part !== undefined;
  const line = lineOf(task);
  const said = part ? task : (s.erisTasks.find((t) => t.key === line) ?? task);
  const stop = part ? stopTask(ctx, task.key) : stopLine(ctx, line);
  const workers = assigned(part ? [task] : tasksOf(s.erisTasks, line), s.helpers).some(
    activeWorker,
  );
  return stop.then((stopped) =>
    workers
      ? erisText(lang, stopped ? "task.requested" : "task.unconfirmed")
      : erisText(lang, stopped ? "task.stopped" : "task.notStopped", {
          n: part ? partLabel(task) : said.n,
          line: short(said.line),
        }),
  );
}
