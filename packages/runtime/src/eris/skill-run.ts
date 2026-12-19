/**
 * A skill at work (ADR 0833), inside a protocol's run (`protocol-run.ts`): its blanks are filled
 * first (a date and a week from today, the rest asked in words), then each step on the computer
 * goes to computer.steps.run, which does it as Eris's act with her approvals; one run is one task,
 * so "Allow for this task" covers its later steps. A step whose element is gone is handed to her
 * as a line of her own: her turn finds what does the same now and does it, and the step she took
 * (computer.steps.trail of that turn) replaces the kept one, so the skill is fixed for next time.
 */
import type { BridgeClient, Language } from "@endue-ai/bridge";
import type { ShellCtx } from "../shell/context";
import type { Store } from "../shell/state";
import { asksFor } from "./asks";
import { erisText } from "./copy";
import { runLine } from "./lines";
import {
  type ActStep,
  type Blank,
  PROTOCOLS,
  type Protocol,
  phraseKey,
  protocolsOf,
} from "./protocols";
import { asked, filled } from "./skill-blanks";
import { computerOf, fixOf, repaired } from "./skill-steps";
import { actText } from "./skill-words";

const SEE = { permission: "computer:see" } as const;
const CONTROL = { permission: "computer:control" } as const;

type Ctx = Pick<ShellCtx, "store" | "eris" | "runtime">;
type Core = Pick<BridgeClient, "call">;

/** The lines her repair turns run: the offer of a way of hers never follows one. */
const repairs = new WeakMap<Store, Set<string>>();

/** Whether `line` is a repair a skill's run handed her. */
export const isRepair = (store: Store, line: string): boolean =>
  repairs.get(store)?.has(line.trim()) ?? false;

/** The turn id of the newest task of hers that ran `line`, once it has one. */
function turnOf(store: Store, line: string): string | undefined {
  const tasks = store.get().erisTasks.filter((t) => t.line === line.trim() && t.turnId);
  return tasks.sort((a, b) => b.key - a.key)[0]?.turnId;
}

export interface SkillRun {
  /** `p` with its blanks filled for this run; undefined, said, when one got no value. */
  prepare(p: Protocol): Promise<Protocol | undefined>;
  /** Do step `i` of `p`; rejects when it failed and was not found again. */
  act(p: Protocol, i: number, step: ActStep): Promise<void>;
}

export function skillRun(ctx: Ctx, core: Core, task: string, today = () => new Date()): SkillRun {
  const { store } = ctx;
  const lang = (): Language => store.get().lang;
  const settings = ctx.runtime.settings;

  /** Ask for a blank's value in words; resolves with the line the person answered. */
  const ask = (p: Protocol, blank: Blank) =>
    new Promise<string>((answer) => {
      asksFor(store).add({
        id: `skill:${phraseKey(p.phrase)}:${blank.name}`,
        kind: "input",
        line: erisText(lang(), "skill.blank.ask", {
          name: p.phrase,
          blank: blank.name,
          example: blank.example,
        }),
        tier: 2,
        urgent: true,
        reply: (line) => answer(line.trim()),
      });
    });

  const prepare = async (p: Protocol): Promise<Protocol | undefined> => {
    const blanks = p.blanks ?? [];
    const values: Record<string, string> = {};
    for (const blank of asked(blanks, today())) values[blank.name] = await ask(p, blank);
    const done = filled(p.steps, blanks, values, today());
    if ("missing" in done) {
      ctx.eris.say(erisText(lang(), "skill.blank.none", { name: p.phrase, blank: done.missing }));
      return undefined;
    }
    return { ...p, steps: done.steps };
  };

  /** Keep `p` (the setting's own, with its blanks) with step `i` naming what was found. */
  const fix = (phrase: string, i: number, found: Parameters<typeof repaired>[2]) => {
    const key = phraseKey(phrase);
    const kept = protocolsOf(settings.get<unknown>(PROTOCOLS, []));
    settings.set(
      PROTOCOLS,
      kept.map((p) => (phraseKey(p.phrase) === key ? repaired(p, i, found) : p)),
    );
  };

  /** Her turn finds the gone step's element and does it; the step she took, or undefined. */
  const findAgain = async (p: Protocol, i: number, step: ActStep) => {
    const n = i + 1;
    ctx.eris.say(erisText(lang(), "skill.repairing", { name: p.phrase, n }));
    const line = erisText(lang(), "skill.repairLine", {
      app: step.name,
      step: actText(step, lang()),
      title: step.title ?? step.role ?? "",
    });
    const quiet = repairs.get(store) ?? new Set<string>();
    repairs.set(store, quiet.add(line.trim()));
    const reply = (await runLine(store, line).catch(() => undefined)) as
      | { reason?: string }
      | undefined;
    const turn = turnOf(store, line);
    if (!reply || reply.reason || !turn) return undefined;
    const trail = await core
      .call("computer.steps.trail", { turn, scope: SEE })
      .catch(() => undefined);
    return trail ? fixOf(trail.steps, step) : undefined;
  };

  const act = async (p: Protocol, i: number, step: ActStep): Promise<void> => {
    const answer = await core.call("computer.steps.run", {
      steps: [computerOf(step)],
      task,
      scope: CONTROL,
    });
    const failed = answer.failed;
    if (!failed) return;
    if (!failed.gone) throw new Error(failed.message);
    const found = await findAgain(p, i, step);
    if (!found) {
      ctx.eris.say(
        erisText(lang(), "skill.repairFailed", {
          name: p.phrase,
          n: i + 1,
          step: actText(step, lang()),
        }),
      );
      throw new Error(failed.message);
    }
    fix(p.phrase, i, found);
    ctx.eris.say(erisText(lang(), "skill.repaired", { name: p.phrase, n: i + 1 }));
  };

  return { prepare, act };
}
