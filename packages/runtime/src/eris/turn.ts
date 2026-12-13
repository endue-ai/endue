/**
 * Eris's turns on the desk (FT-06, ADR 0409): each line the talk line or her ear gives her opens
 * the card of its turn (`turn-card.ts`). The desk tells the card what each call names (the window
 * or agent in its arguments, as the errands read them, `Commands.watchRuns`), which approval waits
 * for the person, the work the turn handed to other agents as it stands (the receipts of
 * `desk.eris.delegate`, followed in the store after the turn ends), and what the card's buttons do:
 * Stop asks the core to stop the turn, a row brings its window forward, Review has her ask the
 * approval again (ADR 0621), and an agent's row stops its run or opens its conversation. The card
 * keeps clear of the field the person types in and of the talk line. Whoever follows how far along
 * she is (`progress-board.ts`, ADR 0670) hears each turn begin, her answer start, the turn end and
 * the work it handed off. What she checked before saying it is done (`desk.eris.check`, ADR 0671)
 * shows on the card, and each turn's check is counted.
 */
import type { BrainReply, BrainStep, BrainTurnHooks } from "../bridge/types";
import { countMetric } from "../metrics/count";
import { windowsOf } from "../shell/actions";
import type { ShellCtx } from "../shell/context";
import { surfaceTitle } from "../shell/titles";
import { focusTab, showApp } from "../shell/windows";
import { ASK_ENDUE } from "../system/endue-commands";
import { agentHome } from "../system/endue-ids";
import { ASK_NOW } from "./ask-mount";
import { CHECK_COMMAND, gapIn, mergeParts, type Part, partsOf } from "./check";
import { helperFace } from "./faces";
import { PROGRESS_COMMAND } from "./progress";
import type { TurnWatch } from "./progress-board";
import type { Avoid, Box } from "./said";
import { trackTask } from "./tasks";
import { mountTurnCard, type TurnCard } from "./turn-card";
import type { Component, Hint, Row } from "./turn-model";

/** Who runs a command of the desk's as Eris's tool call (`system/local-agent-commands.ts`). */
const ERIS = "agent:eris";
/** Her hand-off of work to other agents; its receipt names the batch (`delegation.ts`). */
const DELEGATE = "desk.eris.delegate";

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
  begin(line: string, about?: string[], spoken?: boolean): TurnHandle;
  /** What her card keeps clear of now, in `root`'s coordinates. */
  avoid(root: HTMLElement, resting: boolean): Avoid;
  /** Ask the core to stop the turn in flight; false when none runs. */
  stop(): boolean;
  dispose(): void;
}

const boxIn = (el: Element | null, root: HTMLElement): Box | null => {
  if (!el || el.getClientRects().length === 0) return null;
  const r = el.getBoundingClientRect();
  const f = root.getBoundingClientRect();
  return { x: r.left - f.left, y: r.top - f.top, width: r.width, height: r.height };
};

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

  const press = (row: Row) => {
    if (row.window) return void focusTab(ctx, row.window);
    if (row.kind === "app") return void showApp(ctx, row.key.slice("app:".length));
    if (row.kind === "agent")
      return void ctx.runtime?.commands.run(
        "desk.agents.open",
        row.agent ? { agent: row.agent } : {},
      );
    if (row.kind === "endue") conversation(row);
  };
  const conversation = (row: Row) => {
    const url = urls.get(row.key) ?? (row.agent ? agentHome(row.agent) : undefined);
    if (url) void ctx.bridge.studio?.open(url);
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
      review: () => void ctx.runtime.commands.run(ASK_NOW).catch(() => undefined),
      stopRun: (row) => {
        const s = ctx.store.get();
        const run = s.localRuns.find(
          (r) => r.agent === row.agent && r.state === "running" && s.erisRuns.includes(r.runId),
        );
        if (run) void ctx.bridge.localAgents?.stop(run.runId);
      },
      conversation,
      openConversation: (url) => void ctx.bridge.studio?.open(url),
    },
    announce,
    (row) => helperFace(ctx.store.get(), row),
  );
  const work = (rows: ReturnType<typeof handed>) => {
    card.work(rows);
    watch?.()?.work(rows);
  };
  const offWork = ctx.store.watch(
    (s) => (batches.size ? handed(s) : null),
    (rows) => work(rows ?? []),
  );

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
  /** An ask's answer that says it did not get through: endue AI refused it, and why. */
  const refusal = (result: unknown): string | undefined => {
    const said = (result ?? {}) as { state?: unknown; message?: unknown };
    if (said.state !== "failed") return undefined;
    return typeof said.message === "string" ? said.message.trim() : "";
  };
  const offRuns = ctx.runtime?.commands?.watchRuns?.(({ id, args, caller }) => {
    if (caller !== ERIS || !card.running()) return undefined;
    if (id === CHECK_COMMAND) {
      checked = mergeParts(checked, partsOf(args));
      card.checked(checked);
      return undefined;
    }
    const hint = hintOf(args);
    if (hint.window || hint.agent) card.hint(id, hint);
    return (result) => {
      const batch = (result as { batch?: unknown } | null)?.batch;
      if (id === DELEGATE && typeof batch === "string") {
        batches.add(batch);
        work(handed(ctx.store.get()));
      }
      const url = (result as { conversationUrl?: unknown } | null)?.conversationUrl;
      if (typeof url === "string" && hint.agent) urls.set(`endue:${hint.agent.id}`, url);
      const failed = id === ASK_ENDUE && hint.agent ? refusal(result) : undefined;
      if (failed !== undefined) card.hint(id, { ...hint, failed });
      const more = hintOf(result);
      if (more.window && !hint.window) card.hint(id, { ...hint, window: more.window });
    };
  });

  return {
    card,
    begin(line, about = [], spoken = false) {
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
      // Every turn is a task of hers, whichever the card follows (ADR 0728).
      const task = trackTask(ctx.store, line, spoken, () => ctx.ticker.now());
      return {
        step: (step) => {
          task.step(step);
          // Her word on how far along she is shows as the card's progress, and her check as the
          // parts she checked, not as rows.
          const own = step.command === PROGRESS_COMMAND || step.command === CHECK_COMMAND;
          if (live() && !own) card.step(step);
        },
        hooks: {
          started: (id) => {
            task.named(id);
            if (!live()) return;
            turnId = id;
            if (stopAsked) void ctx.bridge.brain.stop?.(id);
          },
          answer: (soFar) => {
            if (!live()) return;
            card.answer(soFar);
            if (soFar.trim()) watch?.()?.answering();
          },
          needs: (approvalId, waiting) => {
            task.waiting(waiting);
            if (live()) card.needs(approvalId, waiting);
          },
        },
        end: (reply) => {
          task.end(reply);
          // Each request's end is counted, done, stopped or failed (ADR 0666).
          const reason = reply.reason;
          countMetric(
            ctx,
            !reason ? "request.done" : reason === "stopped" ? "request.stopped" : "request.failed",
          );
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
    avoid(root, resting) {
      const doc = root.ownerDocument;
      const line = boxIn(doc.querySelector(".composer"), root);
      const active = doc.activeElement as HTMLElement | null;
      const typing =
        active &&
        !active.closest(".composer") &&
        (active instanceof HTMLInputElement ||
          active instanceof HTMLTextAreaElement ||
          active.isContentEditable);
      return { line, field: typing ? boxIn(active, root) : null, resting };
    },
    dispose() {
      offRuns?.();
      offWork();
    },
  };
}
