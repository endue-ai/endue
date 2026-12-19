/**
 * Protocols at work (ADR 0622). A line that is a protocol's phrase runs its steps one after another,
 * each once the one before ended: a line as her turn (`lines.ts`), a routine through
 * `desk.routines.run`, a task through her delegation queue. Before each step the run checks the
 * halt (JV-10); a failed step stops it unless it may go on; a step that sends, pays, publishes or
 * deletes asks through her questions with the number first (ADR 0621). She says each step as it
 * starts and how the run ended, and her progress board follows the run for "how far along?" (ADR
 * 0670). A failure undoes nothing; the person's "되돌려" after a run takes it back as one (issue 1395).
 * A teaching line ("작업 모드라고 하면 …") is read back and asked about before it is kept, and
 * refused when the phrase clashes with a built-in command, a shortcut phrase or a routine's name,
 * unless the person says theirs wins.
 * "<routine name> 실행" runs that routine. `takeProtocol` answers at once, or leaves the line,
 * after a line about watching the person (`skill-take.ts`). A skill's steps on the computer (ADR
 * 0833) run through `skill-run.ts`, its blanks filled first, and are not said one by one.
 */
import type { BridgeClient, Language } from "@endue-ai/bridge";
import type { ShellCtx } from "../shell/context";
import type { Store } from "../shell/state";
import { critical } from "./ask-words";
import { asksFor } from "./asks";
import { erisText } from "./copy";
import { admitTask } from "./delegation";
import { runLine } from "./lines";
import { progressFor } from "./progress-mount";
import { keepRun, LISTED, ledgerOf, runRequests } from "./protocol-acts";
import {
  type Known,
  refusalOf,
  stepOf,
  stepText,
  type Teaching,
  teachingOf,
} from "./protocol-teach";
import {
  MAX_PHRASES,
  PROTOCOLS,
  type Protocol,
  phraseKey,
  protocolOf,
  protocolsOf,
  type RoutineName,
  routineRunOf,
  routinesNamed,
  type Step,
  VOICE_KNOWS,
} from "./protocols";
import { type SkillRun, skillRun } from "./skill-run";
import { takeSkill } from "./skill-take";

const ROUTINES_RUN = "desk.routines.run";

type Ctx = Pick<ShellCtx, "store" | "eris" | "runtime">;
type Key = Parameters<typeof erisText>[1];
type Taker = (line: string) => Promise<string> | undefined;

const takers = new WeakMap<Store, Taker>();

/** Run, teach or start what `line` says: her reply, or undefined at once when it says none. */
export function takeProtocol(ctx: { store: Store }, line: string): Promise<string> | undefined {
  return takeSkill(ctx, line) ?? takers.get(ctx.store)?.(line);
}

export function mountProtocols(ctx: Ctx, core: Pick<BridgeClient, "onEvent" | "call">): () => void {
  const { store } = ctx;
  const settings = ctx.runtime.settings;
  const lang = (): Language => store.get().lang;
  const t = (key: Key, params?: Record<string, string | number>) => erisText(lang(), key, params);
  const protocols = () => protocolsOf(settings.get<unknown>(PROTOCOLS, []));
  let routines: RoutineName[] = [];
  /** Halts heard (`brain.halted`): a run that sees the count move stops before its next step. */
  let halts = 0;
  /** Runs started, for each run's own id on the progress board. */
  let runs = 0;

  const known = (): Known => {
    const s = store.get();
    return {
      routines,
      agents: [
        ...s.localAgents.map((a) => ({ source: "local" as const, id: a.id, name: a.name })),
        ...s.endue.agents.map((a) => ({ source: "endue" as const, id: a.id, name: a.name })),
      ],
    };
  };
  const loadRoutines = () =>
    core.call("routines.list", {}).then(
      (listed) => {
        routines = listed.routines.map(({ routine }) => ({ id: routine.id, name: routine.name }));
      },
      () => {},
    );

  /** Ask before a step that cannot be taken back; resolves with the person's yes or no. */
  const confirm = (p: Protocol, n: number, step: Step) =>
    new Promise<boolean>((answer) => {
      asksFor(store).add({
        id: `protocol:${phraseKey(p.phrase)}:${n}`,
        kind: "approval",
        line: t("protocol.ask", { phrase: p.phrase, n, step: stepText(step, lang()) }),
        tier: 3,
        urgent: true,
        yes: () => answer(true),
        no: () => answer(false),
      });
    });

  const runStep = async (step: Step) => {
    if (step.kind === "line") {
      // No reply is a brain that failed; a reason is a turn that could not finish.
      const reply = (await runLine(store, step.text)) as { reason?: string } | undefined;
      if (!reply || reply.reason) throw new Error(reply?.reason ?? "failed");
    } else if (step.kind === "routine") {
      await ctx.runtime.commands.run(ROUTINES_RUN, { id: step.id });
    } else if (step.kind === "agent") {
      const task = { source: step.source, agent: step.agent, task: step.task };
      if ((await admitTask(store, task)) === undefined) throw new Error("no queue");
    }
  };

  const steps = async (
    p: Protocol,
    moved: (done: number, words: string, step: Step) => void,
    skill: SkillRun,
  ) => {
    const started = halts;
    const count = p.steps.length;
    const phrase = p.phrase;
    for (const [i, kept] of p.steps.entries()) {
      const n = i + 1;
      // A line edited in Settings may name a routine or an agent: read it as a teaching would.
      const step = kept.kind === "line" ? { ...stepOf(kept.text, known()), goOn: kept.goOn } : kept;
      const words = stepText(step, lang());
      if (halts !== started)
        return ctx.eris.say(t("protocol.halted", { phrase, n, count, done: i }));
      if (step.kind === "line" && critical(step.text) && !(await confirm(p, n, step)))
        return ctx.eris.say(t("protocol.declined", { phrase, n, count, done: i }));
      moved(i, words, step);
      // A skill's steps on the computer take a moment each: only its start and end are said.
      if (step.kind !== "act") ctx.eris.say(t("protocol.step", { phrase, n, count, step: words }));
      try {
        await (step.kind === "act" ? skill.act(p, i, step) : runStep(step));
      } catch {
        if (!step.goOn)
          return ctx.eris.say(t("protocol.failed", { phrase, n, count, step: words, done: i }));
      }
    }
    ctx.eris.say(t("protocol.done", { phrase, count }));
  };

  /** Her ledger's newest requests; undefined on a desk without one. */
  const ledger = () => core.call("brain.acts", { limit: LISTED }).then(ledgerOf, () => undefined);

  /**
   * Run `p`, followed on her progress board so "how far along?" names its count (ADR 0670), and
   * kept with the requests it made so "되돌려" takes the run back as one (issue 1395).
   */
  const run = async (kept: Protocol) => {
    runs += 1;
    const skill = skillRun(ctx, core, `skill-${runs}`);
    const p = kept.steps.some((s) => s.kind === "act") ? await skill.prepare(kept) : kept;
    if (!p) return;
    const seen = { id: `protocol:${runs}`, phrase: p.phrase, total: p.steps.length };
    const names: string[] = [];
    const before = await ledger();
    try {
      await steps(
        p,
        (done, words, step) => {
          if (step.kind === "line" || step.kind === "routine")
            names.push(step.kind === "line" ? step.text : step.name);
          progressFor(store)?.protocol({ ...seen, done, step: words });
        },
        skill,
      );
    } finally {
      progressFor(store)?.protocol({ ...seen, done: seen.total, ended: true });
    }
    const after = before && (await ledger());
    const made = before && after ? runRequests(before, after, names) : undefined;
    keepRun(store, made ? { phrase: p.phrase, requests: made } : undefined);
  };

  /** What the phrase clashes with, in words, or undefined. */
  const clashOf = async (phrase: string): Promise<string | undefined> => {
    const [routine] = routinesNamed(phrase, routines);
    if (routine) return t("protocol.clashRoutine", { name: routine.name });
    const knows = (await ctx.runtime.commands
      .run(VOICE_KNOWS, { text: phrase, lang: lang() })
      .catch(() => undefined)) as { command?: boolean; shortcut?: string } | undefined;
    if (knows?.shortcut) return t("protocol.clashShortcut", { name: knows.shortcut });
    return knows?.command ? t("protocol.clashCommand") : undefined;
  };

  const save = (protocol: Protocol) => {
    const key = phraseKey(protocol.phrase);
    const others = protocols().filter((p) => phraseKey(p.phrase) !== key);
    settings.set(PROTOCOLS, [...others, protocol].slice(-MAX_PHRASES));
  };

  const teach = async (teaching: Teaching): Promise<string> => {
    const phrase = teaching.phrase;
    const refusal = refusalOf(teaching);
    if (refusal) return t(`protocol.refuse.${refusal}`, { phrase });
    await loadRoutines();
    const clash = await clashOf(phrase);
    if (clash && !teaching.wins) return t("protocol.clash", { phrase, what: clash });
    const steps = teaching.steps.map((s) => stepOf(s, known()));
    const protocol: Protocol = { phrase, steps, ...(clash ? { wins: true } : {}) };
    const listed = steps.map((s) => stepText(s, lang())).join(", ");
    asksFor(store).add({
      id: `teach:${phraseKey(phrase)}`,
      kind: "approval",
      line: t("protocol.confirm", { phrase, steps: listed }),
      tier: 2,
      urgent: true,
      replies: { yes: t("protocol.saved", { phrase }), no: t("protocol.dropped") },
      yes: () => save(protocol),
      no: () => {},
    });
    return "";
  };

  const runRoutine = async (name: string, found: RoutineName[]): Promise<string> => {
    if (found.length > 1) return t("protocol.routineTwo", { name, count: found.length });
    const [routine] = found;
    if (!routine) return t("protocol.failedRoutine", { name });
    await ctx.runtime.commands.run(ROUTINES_RUN, { id: routine.id });
    return t("protocol.routineRan", { name: routine.name });
  };

  const take: Taker = (line) => {
    const teaching = teachingOf(line);
    if (teaching) return teach(teaching);
    const protocol = protocolOf(line, protocols());
    if (protocol) {
      void run(protocol);
      return Promise.resolve(
        t("protocol.start", { phrase: protocol.phrase, count: protocol.steps.length }),
      );
    }
    const name = routineRunOf(line);
    const found = name ? routinesNamed(name, routines) : [];
    if (name && found.length > 0)
      return runRoutine(name, found).catch(() => t("protocol.failedRoutine", { name }));
    return undefined;
  };
  takers.set(store, take);

  void loadRoutines();
  const off = core.onEvent((event) => {
    if (event.event === "brain.halted" && event.data.halted) halts += 1;
    else if (event.event === "routines.changed" && event.data.routineId && !event.data.run)
      void loadRoutines();
  });
  return () => {
    off();
    if (takers.get(store) === take) takers.delete(store);
  };
}
