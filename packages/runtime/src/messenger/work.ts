/**
 * A request from the chat, from its line to her answer there (ADR 0960). At home her island says
 * where it came from; in the chat she writes at once, says in one short line that she starts when the
 * line asks for work, and tells there what she does while it lasts, in the same message. Her answer
 * is a message of its own, with a button for what she did where that was kept (ADR 0831). Work she
 * handed to others, or split, is told twice: that it goes on, and what came of it.
 */
import type { BridgeClient } from "@endue-ai/bridge";
import { erisText } from "../eris/copy";
import { doingWords } from "../eris/doing-words";
import { ARRIVED_MS, ENDED_MS, type FarReply, farFor } from "../eris/far";
import { farLine } from "../eris/lines";
import { outcomeOf, requestOf } from "../eris/task-results";
import { type ErisTask, isOpen } from "../eris/tasks";
import type { ShellCtx } from "../shell/context";
import { type Chat, plainly } from "./chat";
import { type MessengerCopy, messengerText } from "./copy";
import { onlyTalk } from "./send-words";

/** Her answer may come first: only then she says that she starts. */
export const ACK_MS = 500;
/** A line that only talks or asks is told so late that she looks into it. */
export const ACK_LATE_MS = 6000;
/** Her message about what she does changes at most this often. */
export const STEP_MS = 3000;
/** The messenger forgets that she writes after five seconds. */
export const TYPING_MS = 4500;
/** She shows that she writes for this long at most. */
export const TYPING_MOST_MS = 60_000;

export type WorkCtx = Pick<ShellCtx, "store" | "ticker" | "platform" | "attention">;

export interface Work {
  /** Do what `text` asks, and answer in the chat; resolves once it did. */
  run(text: string): Promise<void>;
  /** A question of a request waits in the chat, or none does: she does not write meanwhile. */
  asking(waits: boolean): void;
  /** A press on the button under her answer `message`; false when it has none of hers. */
  replay(message: number): Promise<boolean>;
}

const SEE = { permission: "computer:see" } as const;

export function mountWork(ctx: WorkCtx, core: Pick<BridgeClient, "call">, chat: Chat): Work {
  const { store, ticker } = ctx;
  const far = farFor(store);
  const lang = () => store.get().lang;
  const t = (key: MessengerCopy, params?: Record<string, string | number>) =>
    messengerText(lang(), key, params);
  /** Her answers with a replay's button, by message: the turn it shows. */
  const replays = new Map<number, string>();
  let asked = false;

  /** That she writes, now and until it is ended. */
  const writing = () => {
    const until = ticker.now() + TYPING_MOST_MS;
    let off: (() => void) | undefined;
    const beat = () => {
      if (!asked) chat.typing();
      off = ticker.now() < until ? ticker.after(TYPING_MS, beat) : undefined;
    };
    beat();
    return () => off?.();
  };

  /** What `task` does now, as her message says it. */
  const stepOf = (task: ErisTask): string | undefined => {
    if (task.plan?.step) return t("step", { what: task.plan.step });
    const doing = doingWords(lang(), task);
    if (doing) return t("doing", { what: doing });
    return task.now ? t("step", { what: task.now }) : undefined;
  };

  /** Her one message that she starts, and what she does in it while it changes. */
  const starting = (text: string) => {
    const first = t(ctx.platform === "mac" ? "ack.mac" : "ack.computer");
    let said: Promise<number | undefined> | undefined;
    let shown = first;
    let next = "";
    let wait: (() => void) | undefined;
    let over = false;
    const say = () => {
      offAck();
      if (over || said) return;
      shown = next || first;
      said = chat.send(shown, { quiet: true });
      hold();
    };
    const change = (words: string) =>
      said?.then((id) => (id === undefined ? undefined : chat.edit(id, { text: words })));
    /** The next change waits its turn; the newest words win. */
    const hold = () => {
      wait = ticker.after(STEP_MS, () => {
        wait = undefined;
        if (over || !next || next === shown) return;
        shown = next;
        void change(shown);
        hold();
      });
    };
    const offAck = ticker.after(onlyTalk(text) ? ACK_LATE_MS : ACK_MS, say);
    return {
      step(words: string) {
        next = `${first} ${words}`;
        if (!said) return say();
        if (wait || next === shown) return;
        shown = next;
        void change(shown);
        hold();
      },
      end() {
        over = true;
        offAck();
        wait?.();
        // What she was doing is over: only that she started stays.
        if (said && shown !== first) void change(first);
      },
    };
  };

  /** The seconds of what turn `id` did, when it was kept and this computer can make a video of it. */
  const secondsOf = async (id: string | undefined): Promise<number | undefined> => {
    if (!id || ctx.platform !== "mac") return undefined;
    const kept = await core.call("computer.replays.get", { id, scope: SEE }).catch(() => undefined);
    return kept && kept.replay.frames > 0
      ? Math.max(1, Math.round(kept.replay.seconds))
      : undefined;
  };

  /** Her answer in the chat and on her island. */
  const answer = async (reply: FarReply, turnId?: string): Promise<void> => {
    const text = plainly(reply.text) || t("empty");
    const seconds = reply.failed ? undefined : await secondsOf(turnId);
    const choices =
      seconds === undefined ? undefined : [{ id: "replay", label: t("replay", { seconds }) }];
    far.show({ ring: reply.failed ? "problem" : "done", line: text }, ENDED_MS, ticker);
    const message = await chat.send(text, choices ? { choices } : {});
    if (message !== undefined && choices && turnId) replays.set(message, turnId);
  };

  const headOf = (key: number | undefined) => store.get().erisTasks.find((x) => x.key === key);
  const groupOf = (head: ErisTask) => requestOf(store.get().erisTasks, head);

  /** Once the work a request handed on or split has ended: what came of it. */
  const later = (key: number): Promise<FarReply> =>
    new Promise((resolve) => {
      let off: (() => void) | undefined;
      const read = () => {
        const head = headOf(key);
        const group = head ? groupOf(head) : [];
        if (group.some(isOpen)) return;
        off?.();
        const sum = group.find((x) => x.sums) ?? head;
        const said =
          sum?.reply ??
          group
            .map((x) => x.reply ?? x.answer ?? "")
            .filter(Boolean)
            .join("\n\n");
        resolve({ text: said, ...(outcomeOf(group) === "failed" ? { failed: true } : {}) });
      };
      off = store.watch((s) => s.erisTasks, read);
      read();
    });

  return {
    async run(text) {
      far.show(
        { ring: "working", state: erisText(lang(), "far.arrived"), line: text },
        ARRIVED_MS,
        ticker,
      );
      const stop = writing();
      const start = starting(text);
      let key: number | undefined;
      const watch = store.watch(
        (s) => s.erisTasks,
        () => {
          const head = headOf(key);
          const now = head && groupOf(head).findLast((x) => x.state === "running" && x.calls > 0);
          const words = now && stepOf(now);
          if (words) start.step(words);
        },
      );
      const locked = ctx.attention?.now().listen === false;
      let reply: FarReply | undefined;
      try {
        reply = await farLine(store, text, {
          ...(locked ? { locked } : {}),
          began: (begun) => {
            key = begun;
          },
        });
      } catch {
        reply = undefined;
      }
      const head = headOf(key);
      const goesOn = reply && !reply.failed && head && groupOf(head).some(isOpen);
      if (goesOn && head) {
        if (reply?.text.trim()) await chat.send(plainly(reply.text), { quiet: true });
        reply = await later(head.key);
      }
      watch();
      stop();
      start.end();
      if (reply) return answer(reply, headOf(key)?.turnId);
      far.show({ ring: "problem", line: t("unreachable") }, ENDED_MS, ticker);
      await chat.send(t("unreachable"));
    },
    asking(waits) {
      asked = waits;
    },
    async replay(message) {
      const turnId = replays.get(message);
      if (!turnId) return false;
      chat.typing();
      if (!(await chat.film(t("replay.shown"), turnId))) await chat.send(t("replay.failed"));
      return true;
    },
  };
}
