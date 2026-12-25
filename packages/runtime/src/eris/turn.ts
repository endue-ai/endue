/**
 * Eris's turns on the desk (FT-06, ADR 0409): each line the talk line or her ear gives her opens
 * the card of its turn (`turn-card.ts`). The desk tells the card what each call names (the window
 * or agent in its arguments, `Commands.watchRuns`), which approval waits for the person, the work
 * handed to other agents (`desk.eris.delegate`'s receipts, followed after the turn ends), and what
 * its buttons do: Stop stops the turn, a row brings its window forward or, the work folder's,
 * opens the log of the work there (ADR 0892), Review has her ask the approval again (ADR 0621), an
 * agent's row stops its run or opens its conversation. The card keeps clear of the field the
 * person types in and of the talk line. Her progress board (ADR 0670) hears each turn begin, her
 * answer start, the turn end and the work it handed off; her answer place her words as they come
 * (ADR 0875). Her check (`desk.eris.check`, ADR 0671) shows on the card and is counted. Every turn
 * is a task of hers (ADR 0728): a run's names, her plan, check and hand-offs go to the task whose
 * call it is (ADR 0758). A line that comes after a task of hers (`desk.eris.after`) joins its line
 * and waits for it in the core (ADR 0779); one she splits (ADR 0781) runs its parts as its tasks.
 */
import type { BrainReply, BrainStep, BrainTurnHooks } from "../bridge/types";
import type { RunWatcher } from "../commands";
import { answerHub } from "../eris-answer/hub";
import { countMetric } from "../metrics/count";
import { windowsOf } from "../shell/actions";
import type { ShellCtx } from "../shell/context";
import { surfaceTitle } from "../shell/titles";
import { ASK_ENDUE } from "../system/endue-commands";
import { openTalk, type Press } from "../system/endue-open";
import { mountWorkLog } from "../work/log-view";
import { ASK_NOW } from "./ask-mount";
import { CHECK_COMMAND, gapIn, mergeParts, type Part, partsOf } from "./check";
import { helperFace } from "./faces";
import { COMPUTER, osAnsweredOf, osHintOf, PHONE } from "./os-apps";
import { PROGRESS_COMMAND, planOf } from "./progress";
import type { TurnWatch } from "./progress-board";
import { pressRow } from "./row-press";
import type { Avoid } from "./said";
import { AFTER_COMMAND, mountAfter, turnOf } from "./task-after";
import { completed, firstAction, followTurns } from "./task-completion";
import { followOf } from "./task-follow";
import { joinOf, lineOf } from "./task-lines";
import { RunMatcher, type RunSlot } from "./task-runs";
import { mountSplit, SPLIT_COMMAND } from "./task-split";
import { type TaskHandle, trackOn } from "./tasks";
import { avoidOf } from "./turn-avoid";
import { mountTurnCard, type TurnCard } from "./turn-card";
import { type Component, FOLDER_ROW, type Hint, learnedOf, type Row } from "./turn-model";

/** Who runs a command of the desk's as Eris's tool call (`system/local-agent-commands.ts`). */
const ERIS = "agent:eris";
/** Her hand-off of work to other agents; its receipt names the batch (`delegation.ts`). */
const DELEGATE = new Set(["desk.eris.delegate", "desk.eris.add-to-task", "desk.eris.hand-over"]);
/** What a run's answer tells the turn and its task. */
interface Said {
  batch?: string;
  url?: string;
  failed: string | undefined;
  more: Hint;
}

/** How long a split waits to hear which task called it: the core tells a call before it runs it. */
const CLAIM_MS = 3000;
/** The asks whose answer says when the agent did not get it done: endue AI's and a local one's. */
const ASKS = new Set([ASK_ENDUE, "desk.agents.ask", "desk.agents.work"]);

/** One turn, as the code that sends the line feeds it. */
export interface TurnHandle {
  step(step: BrainStep): void;
  hooks: BrainTurnHooks;
  end(reply: Pick<BrainReply, "text" | "reason">): void;
}

export interface Turns {
  readonly card: TurnCard;
  /**
   * A new turn of `line`; `about` are the windows it names (FT-04), each a waiting row. `spoken`: she
   * heard the line. The card is this turn's from now on: what an older turn sends is dropped (ER-01).
   */
  begin(line: string, about?: string[], spoken?: boolean, lastFrame?: number): TurnHandle;
  /** What her card keeps clear of now, in `root`'s coordinates. */
  avoid(root: HTMLElement, resting: boolean): Avoid;
  /** Ask the core to stop the turn in flight; false when none runs. */
  stop(): boolean;
  dispose(): void;
}

/**
 * Turns on `ctx`'s desk; `announce` says a change of the card politely (her live region); `watch`
 * hears each turn as it goes.
 */
export function mountTurns(
  ctx: ShellCtx,
  announce?: (text: string) => void,
  watch?: () => TurnWatch | undefined,
): Turns {
  let turnId: string | undefined;
  /** The newest turn's number: a turn's handle speaks to the card only while it is the newest. */
  let newest = 0;
  /** Stop was asked before the core named the turn: it is stopped once named. */
  let stopAsked = false;
  /** Where each endue agent's row continues: the conversation its answer names. */
  const urls = new Map<string, string>();
  /** The batches of work the newest turn handed to other agents. */
  const batches = new Set<string>();
  /** What the newest turn checked before saying it is done (ADR 0671). */
  let checked: Part[] = [];
  const handed = (s: ReturnType<typeof ctx.store.get>) =>
    s.helpers.filter((row) => batches.has(row.batch));
  const titled = (id: string) => ({ id, title: surfaceTitle(ctx, id) });

  // Her work in a folder, step by step: its row opens and folds it (ADR 0892).
  const log = mountWorkLog(ctx);
  const press = (row: Row, e?: Press) =>
    row.key === FOLDER_ROW ? log.toggle() : pressRow(ctx, row, urls.get(row.key), e);
  // An endue agent's conversation opens in its window on the desk; ⌘ opens endue.ai (ADR 0774).
  const conversation = (row: Row, e?: Press) => {
    const url = urls.get(row.key);
    openTalk(ctx, { ...(row.agent ? { agent: row.agent } : {}), ...(url ? { url } : {}) }, e);
  };
  const stop = (): boolean => {
    if (!card.running()) return false;
    if (turnId) void ctx.bridge.brain.stop?.(turnId);
    else stopAsked = true;
    return true;
  };
  const card = mountTurnCard(
    document,
    () => ctx.store.get().lang,
    () => ctx.ticker.now(),
    {
      stop: () => void stop(),
      press,
      // She asks what the row waits for again, to be answered in words (ADR 0621).
      review: () => void ctx.runtime.commands.run(ASK_NOW).catch(() => {}),
      stopRun: (row) => {
        const s = ctx.store.get();
        const run = s.localRuns.find(
          (r) => r.agent === row.agent && r.state === "running" && s.erisRuns.includes(r.runId),
        );
        if (run) void ctx.bridge.localAgents?.stop(run.runId);
      },
      conversation,
      openConversation: (url, e) => openTalk(ctx, { url }, e),
      // A stopped app's window loads again, with its last state (`frames/commands.ts`).
      reload: (app) => void ctx.runtime.commands.run("desk.frames.reload", { app }).catch(() => {}),
    },
    announce,
    (row) => helperFace(ctx.store.get(), row),
    log,
  );
  const work = (rows: ReturnType<typeof handed>) => {
    card.work(rows);
    watch?.()?.work(rows);
  };
  const offWork = ctx.store.watch(
    (s) => (batches.size ? handed(s) : null),
    (rows) => work(rows ?? []),
  );

  /** Whether `hint` names anything a row is named after: a window, an agent, an app. */
  const named = (hint: Hint) => !!(hint.window || hint.agent || hint.app);
  /** What a call's arguments (or answer) name: a window, a local agent, an endue agent. */
  const hintOf = (said: unknown): Hint => {
    const named = (said ?? {}) as Record<string, unknown>;
    const hint: Hint = {};
    if (typeof named.window === "string" && named.window) hint.window = titled(named.window);
    const local = typeof named.agent === "string" ? named.agent : undefined;
    const endue = typeof named.agentId === "string" ? named.agentId : undefined;
    const s = ctx.store.get();
    if (local) {
      const name = s.localAgents.find((a) => a.id === local)?.name;
      hint.agent = { id: local, name: name ?? local };
    } else if (endue) {
      // As the agent bar names it; the ID only for an agent the desk does not list.
      const name = s.endue.agents.find((a) => a.id === endue)?.name.trim();
      hint.agent = { id: endue, name: name || endue };
    }
    return hint;
  };
  /**
   * An ask's answer that says it did not get through, and why, as it said it: endue AI refused it,
   * or the local agent's run failed (its error, word for word, ADR 0770).
   */
  const refusal = (result: unknown): string | undefined => {
    const said = (result ?? {}) as { state?: unknown; message?: unknown; error?: unknown };
    if (said.state !== "failed") return undefined;
    const why = typeof said.message === "string" ? said.message : said.error;
    return typeof why === "string" ? why.trim() : "";
  };
  /** What a run's answer tells: its batch of handed work, its conversation, its failure, more names. */
  const answered = (id: string, hint: Hint, result: unknown): Said => {
    const { batch, conversationUrl } = (result ?? {}) as Record<string, unknown>;
    const app = osAnsweredOf(id, result);
    return {
      ...(DELEGATE.has(id) && typeof batch === "string" ? { batch } : {}),
      ...(typeof conversationUrl === "string" && hint.agent ? { url: conversationUrl } : {}),
      failed: ASKS.has(id) && hint.agent ? refusal(result) : undefined,
      // A computer call's answer names the app it reached (ADR 0792).
      more: { ...hintOf(result), ...(app ? { app } : {}) },
    };
  };
  // Her tool to wait for a request still running (ADR 0779).
  const offAfter = mountAfter(ctx);
  /** Her task joins the line of the request of turn `turn` she waits for (ADR 0779). */
  const joinTurn = (t: TaskHandle, turn: string) => {
    const target = ctx.store.get().erisTasks.find((x) => x.turnId === turn);
    if (target) t.join(lineOf(target), target.n);
  };
  /** Which task a run of hers belongs to: her turns run side by side (ADR 0758). */
  const runs = new RunMatcher<TaskHandle>();
  /** The run of `desk.eris.split` heard last: the command, which runs right after, takes it. */
  let splitting: RunSlot<TaskHandle> | undefined;
  /** The newest run of the phone's tool: what it says it is at is that task's (ADR 0954). */
  let phoning: RunSlot<TaskHandle> | undefined;
  /** The task's side of a run: what it names, her plan and check, what its answer tells. */
  const toTask = (id: string, args: unknown, hint: Hint) => {
    const mine = runs.run(id);
    if (id === SPLIT_COMMAND) splitting = mine;
    if (id === PHONE) phoning = mine;
    if (id === PROGRESS_COMMAND) mine.do((t) => t.plan(planOf(args)));
    if (id === CHECK_COMMAND) mine.do((t) => t.checked(partsOf(args)));
    if (id === AFTER_COMMAND) mine.do((t) => joinTurn(t, turnOf(args)));
    if (named(hint)) mine.do((t, call) => t.hint(id, hint, call));
    return ({ batch, url, failed, more }: Said) =>
      mine.do((t, call) => {
        if (batch) t.handed(batch);
        if (url && hint.agent) t.url(`endue:${hint.agent.id}`, url);
        if (failed !== undefined) t.hint(id, { ...hint, failed }, call);
        const learned = learnedOf(hint, more);
        if (learned) t.hint(id, learned, call);
      });
  };
  const heard: RunWatcher = ({ id, args, caller }) => {
    if (id === PROGRESS_COMMAND && PHONE.startsWith(`${caller}.`))
      phoning?.do((t) => t.plan(planOf(args)));
    if (caller !== ERIS) return undefined;
    // A computer call names the app outside the desk it acts in (ADR 0790).
    const app = osHintOf(id, args);
    const hint = { ...hintOf(args), ...(app ? { app } : {}) };
    const task = toTask(id, args, hint);
    const live = card.running();
    if (live && id === CHECK_COMMAND) {
      checked = mergeParts(checked, partsOf(args));
      card.checked(checked);
    }
    // Calls that run together answer in any order: each answer goes to its own call (ADR 0776).
    const call = live ? card.callOf(id) : undefined;
    if (live && id !== CHECK_COMMAND && named(hint)) card.hint(id, hint, call);
    return (result) => {
      const said = answered(id, hint, result);
      task(said);
      if (!live || id === CHECK_COMMAND) return;
      if (said.batch) {
        batches.add(said.batch);
        work(handed(ctx.store.get()));
      }
      if (said.url && hint.agent) urls.set(`endue:${hint.agent.id}`, said.url);
      if (said.failed !== undefined) card.hint(id, { ...hint, failed: said.failed }, call);
      const learned = learnedOf(hint, said.more);
      if (learned) card.hint(id, learned, call);
    };
  };
  // Of the apps' commands, those that work in an app of the computer (ADR 0790).
  const inApps: RunWatcher = (run) => (run.id.startsWith(COMPUTER) ? heard(run) : undefined);
  const { commands } = ctx.runtime ?? {};
  const offRuns = [commands?.watchRuns?.(heard), commands?.watchApps?.(inApps)];

  /** A line of hers with no card or voice (ADR 0781): a part of a request she split, or its sum. */
  const quietly = (task: TaskHandle, text: string): Promise<BrainReply> => {
    const ended = (reply: Pick<BrainReply, "text" | "reason">) => {
      task.end(reply);
      runs.drop(task);
    };
    const step = (s: BrainStep) => {
      task.step(s);
      if (s.kind === "tool") runs.call(task, s.command, s.callId);
      else runs.ended(s.callId, task);
    };
    return ctx.bridge.brain
      .say(text, step, undefined, {
        started: (id) => task.named(id),
        answer: (soFar) => {
          if (soFar.trim()) task.answering();
        },
        needs: (approvalId, waiting) => task.needs(approvalId, waiting),
      })
      .then(
        (reply) => {
          ended(reply);
          return reply;
        },
        (error: unknown) => {
          ended({ text: "", reason: "failed" });
          throw error;
        },
      );
  };
  const offFollow = followTurns(ctx, quietly);
  const offSplit = mountSplit(ctx, {
    caller: () => {
      const slot = splitting;
      splitting = undefined;
      if (!slot) return Promise.resolve(undefined);
      return new Promise((resolve) => {
        const cancel = ctx.ticker.after(CLAIM_MS, () => resolve(undefined));
        slot.do((t) => {
          cancel();
          resolve(t);
        });
      });
    },
    track: (shown, joining) => trackOn(ctx, shown, false, joining),
    say: quietly,
  });

  return {
    card,
    begin(line, about = [], spoken = false, lastFrame) {
      const mine = ++newest;
      const live = () => mine === newest;
      turnId = undefined;
      stopAsked = false;
      urls.clear();
      batches.clear();
      checked = [];
      const open = new Set(windowsOf(ctx.store.get()).map((w) => w.id));
      const waiting: Component[] = about
        .filter((id) => open.has(id))
        .map((id) => ({
          key: `window:${id}`,
          kind: "window",
          name: surfaceTitle(ctx, id),
          window: id,
        }));
      card.begin(line, waiting.length > 1 ? waiting : [], spoken);
      watch?.()?.begin(spoken);
      // Every turn is a task of hers, whichever the card follows (ADR 0728); one that says it
      // comes after a running task joins its line and waits for it (ADR 0779).
      const follow = followOf(line);
      const joined = follow ? joinOf(ctx.store.get().erisTasks, follow) : undefined;
      const task = trackOn(ctx, line, spoken, joined);
      const visual = answerHub(ctx).turn(line);
      let ended = false;
      if (lastFrame !== undefined) firstAction(ctx, task.key, lastFrame);
      return {
        step: (step) => {
          task.step(step);
          if (step.kind === "tool") runs.call(task, step.command, step.callId);
          else runs.ended(step.callId, task);
          // Her word on how far along she is shows as the card's progress, and her check as the
          // parts she checked, not as rows.
          const own = step.command === PROGRESS_COMMAND || step.command === CHECK_COMMAND;
          if (live() && !own) card.step(step);
        },
        hooks: {
          ...(joined ? { after: joined.after } : {}),
          started: (id) => {
            task.named(id);
            if (!live()) return;
            turnId = id;
            log.named(id);
            if (stopAsked) void ctx.bridge.brain.stop?.(id);
          },
          answer: (soFar) => {
            if (soFar.trim()) task.answering();
            visual.answer(soFar);
            if (!live()) return;
            card.answer(soFar);
            if (soFar.trim()) watch?.()?.answering();
          },
          needs: (approvalId, waiting) => {
            task.needs(approvalId, waiting);
            if (live()) card.needs(approvalId, waiting);
          },
        },
        end: (reply) => {
          if (ended) return;
          ended = true;
          task.end(reply);
          visual.end(reply);
          runs.drop(task);
          completed(ctx, task.key);
          if (!live()) return;
          // Her check is counted once per turn, and once more when it found a gap (ADR 0671).
          if (checked.length) countMetric(ctx, "check.done");
          if (gapIn(checked)) countMetric(ctx, "check.gap");
          card.end(reply);
          watch?.()?.end();
          if (reply.reason && reply.reason !== "stopped") ctx.eris.setState("oops");
        },
      };
    },
    stop,
    avoid: avoidOf,
    dispose() {
      for (const off of offRuns) off?.();
      offWork();
      offAfter();
      offFollow();
      offSplit();
      log.dispose();
    },
  };
}
