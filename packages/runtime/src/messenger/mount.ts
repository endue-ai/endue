/**
 * The person's messenger on the desk (ADR 0960): what they write in the chat paired with their own
 * bot is done here as their own words. A line answers her question that waits in the chat first
 * (`asks.ts`), else it is a request (`work.ts`). One that came while the computer slept is asked
 * about before it is done, as its moment may be over. What someone else wrote and they passed on is
 * never taken as their words. While they write there, what she would say first when they are away
 * goes there too. Mounted once by the shell; a desk without a paired chat hears nothing.
 */
import type { BridgeClient, MessengerLineData } from "@endue-ai/bridge";
import { asksFor } from "../eris/asks";
import { erisText } from "../eris/copy";
import { farFor } from "../eris/far";
import { ASKING_MS } from "../eris/hud";
import { alsoTell } from "../phone/tell";
import { mountChatAsks } from "./asks";
import { chatOf, plainly } from "./chat";
import { type MessengerCopy, messengerText } from "./copy";
import { mountWork, type WorkCtx } from "./work";

/** What she cannot take as words is answered once in this while, whatever comes. */
export const EXPLAIN_MS = 30_000;
/** Her own lines go to the chat, while the person is away, this long after they last wrote there. */
export const WARM_MS = 12 * 60 * 60 * 1000;
/** Late requests kept until the person says whether to do them. */
const LATE_MOST = 20;

export function mountMessenger(
  ctx: WorkCtx,
  core: Pick<BridgeClient, "call" | "onEvent">,
): () => void {
  const { store, ticker } = ctx;
  const lang = () => store.get().lang;
  const t = (key: MessengerCopy, params?: Record<string, string>) =>
    messengerText(lang(), key, params);
  const chat = chatOf(core);
  const far = farFor(store);
  const work = mountWork(ctx, core, chat);
  const asks = mountChatAsks(asksFor(store), chat, {
    lang,
    waits: (ask) => {
      work.asking(ask !== undefined);
      if (!ask) {
        // Answered: her island goes back to what she does.
        if (far.view()?.ring === "asking") far.clear();
        return;
      }
      const line = erisText(lang(), ask.far?.sends ? "far.waitSend" : "far.wait");
      far.show({ ring: "asking", state: erisText(lang(), "far.asking"), line }, ASKING_MS, ticker);
    },
  });
  /** Requests that came late, by her message that asks about them. */
  const late = new Map<number, string>();
  let explained = Number.NEGATIVE_INFINITY;
  let wrote = Number.NEGATIVE_INFINITY;

  const explain = (key: "forwarded" | "other") => {
    if (ticker.now() - explained < EXPLAIN_MS) return;
    explained = ticker.now();
    void chat.send(t(key));
  };
  const askLate = async (text: string) => {
    const letters = [...text];
    const line = letters.length > 300 ? `${letters.slice(0, 300).join("")}…` : text;
    const message = await chat.send(t("late", { line }), {
      choices: [
        { id: "now", label: t("button.now") },
        { id: "drop", label: t("button.drop") },
      ],
    });
    if (message === undefined) return;
    late.set(message, text);
    for (const old of [...late.keys()].slice(0, -LATE_MOST)) late.delete(old);
  };
  const pressLate = async (message: number, choice: string): Promise<boolean> => {
    const text = late.get(message);
    if (text === undefined) return false;
    late.delete(message);
    void chat.edit(message, {});
    if (choice === "now") await work.run(text);
    else await chat.send(t("dropped"));
    return true;
  };

  const heard = async (data: MessengerLineData): Promise<void> => {
    const { kind, messageId } = data;
    wrote = ticker.now();
    if (kind === "forwarded" || kind === "other") return explain(kind);
    if (kind === "choice") {
      const choice = data.choice ?? "";
      if (await asks.press(messageId, choice)) return;
      if (await pressLate(messageId, choice)) return;
      if (await work.replay(messageId)) return;
      // A button of before the desk started again, or of a question that ended.
      void chat.edit(messageId, {});
      await chat.send(t(choice === "replay" ? "replay.failed" : "ask.over"));
      return;
    }
    const text = data.text?.trim();
    if (!text) return;
    if ((await asks.line(text, messageId)).taken) return;
    if (data.late) return askLate(text);
    await work.run(text);
  };

  const off = core.onEvent((event) => {
    if (event.event === "messenger.line") void heard(event.data).catch(() => {});
    else if (event.event === "messenger.changed" && event.data.paired) void chat.send(t("hello"));
  });
  // What she promised in the chat, or would say first while they are away, reaches them there.
  const offTell = ctx.attention
    ? alsoTell(ctx.attention, async (text) => {
        if (ticker.now() - wrote > WARM_MS) return false;
        return (await chat.send(plainly(text))) !== undefined;
      })
    : undefined;
  return () => {
    off();
    offTell?.();
    asks.dispose();
  };
}
