/**
 * Her questions of a request from the chat, asked in the chat (ADR 0960): the calls held in it
 * (`Ask.far`) go there as they come, a message as it will go out on a card, the rest as she would say
 * them, each with a button for yes and one for no. A button answers its own question; a line answers
 * the one that waits, and only when it was written after the question showed. A message goes out only
 * on the word that sends it, or the button: a bare yes is asked again. A line that says something else
 * while a message waits takes that message back and goes on to her, for it changes it; a question
 * does not, and the message waits on. The desk's queue stays the one place that decides: a question
 * settled elsewhere loses its buttons.
 */
import type { Language, MessengerChoice } from "@endue-ai/bridge";
import { type Afar, readAfar } from "../eris/ask-afar";
import type { Ask, Asks } from "../eris/asks";
import { drawMail, mailLines } from "./card";
import type { Chat } from "./chat";
import { type MessengerCopy, messengerText } from "./copy";
import { type Mail, mailOf } from "./mail";
import { sendWord } from "./send-words";

export interface ChatAsksOptions {
  lang(): Language;
  /** Picks a tier 3 question's number for the chat (tests fix it). */
  random?: () => number;
  /** A question went to the chat, or none of them waits any more. */
  waits?(ask: Ask | undefined): void;
}

interface Put {
  ask: Ask;
  /** Her message in the chat, once it went. */
  message?: number;
  code?: number;
  mail?: Mail;
}

/** A message goes out with a yes to it, and nothing else that cannot be taken back. */
const sendsOut = (put: Put) => put.mail !== undefined || put.ask.far?.sends === true;

/** What a line or a press did: taken here, or on to her as `line`. */
export type Heard = { taken: true } | { taken: false };
const TAKEN: Heard = { taken: true };
const ON: Heard = { taken: false };

export interface ChatAsks {
  /** Read the person's line `text`, message `at` of the chat. */
  line(text: string, at: number): Promise<Heard>;
  /** A press on her message `message`; false when it is none of these. */
  press(message: number, choice: string): Promise<boolean>;
  dispose(): void;
}

export function mountChatAsks(asks: Asks, chat: Chat, options: ChatAsksOptions): ChatAsks {
  const random = options.random ?? Math.random;
  const t = (key: MessengerCopy, params?: Record<string, string | number>) =>
    messengerText(options.lang(), key, params);
  const puts = new Map<string, Put>();

  const buttons = (put: Put): MessengerChoice[] => {
    const sends = sendsOut(put);
    return [
      { id: "yes", label: t(sends ? "button.send" : "button.yes") },
      { id: "no", label: t(sends ? "button.dont" : "button.no") },
    ];
  };
  const say = async (put: Put) => {
    const { ask, mail } = put;
    chat.typing();
    const drawn = mail && drawMail(options.lang(), mail);
    const end = sendsOut(put)
      ? t("ask.send")
      : put.code !== undefined
        ? t("ask.number", { code: put.code })
        : "";
    const more = drawn?.part ? [{ id: "whole", label: t("button.whole") }] : [];
    const head = drawn ? "" : mail ? mailLines(options.lang(), mail) : ask.line;
    const note = drawn?.part ? t("ask.part") : "";
    const text = [head, [note, end].filter(Boolean).join("\n")].filter(Boolean).join("\n\n");
    put.message = await chat.send(text, {
      ...(drawn ? { picture: drawn.picture } : {}),
      choices: [...buttons(put), ...more],
    });
    // Settled at the desk while it was on its way: there is nothing left to answer.
    if (put.message !== undefined && puts.get(ask.id) !== put) await chat.edit(put.message, {});
  };
  /** The questions the desk holds for the chat, asked there; the settled ones without buttons. */
  const follow = () => {
    const list = asks.list();
    for (const [id, put] of puts) {
      if (list.some((a) => a.id === id)) continue;
      puts.delete(id);
      if (put.message !== undefined) void chat.edit(put.message, {});
    }
    for (const ask of list) {
      if (!ask.far || puts.has(ask.id)) continue;
      const put: Put = { ask };
      const mail = mailOf(ask.far.data);
      if (mail) put.mail = mail;
      if (ask.tier === 3 && !sendsOut(put)) {
        const taken = new Set([...puts.values()].map((p) => p.code));
        let code: number;
        do code = 10 + Math.floor(random() * 90);
        while (taken.has(code));
        put.code = code;
      }
      puts.set(ask.id, put);
      options.waits?.(ask);
      void say(put);
    }
    if (puts.size === 0) options.waits?.(undefined);
  };

  /** Run `act`, done with the question first, as the desk does; what went wrong is said. */
  const run = async (ask: Ask, act: (() => unknown) | undefined): Promise<Heard> => {
    asks.drop(ask.id);
    try {
      await act?.();
    } catch {
      await chat.send(t("ask.failed"));
    }
    return TAKEN;
  };
  const again = async (key: MessengerCopy, params?: Record<string, number>): Promise<Heard> => {
    await chat.send(t(key, params));
    return TAKEN;
  };
  /** Her message is not sent, and the line goes on to her. */
  const change = async (ask: Ask, line: string): Promise<Heard> => {
    asks.drop(ask.id);
    await Promise.resolve()
      .then(() => (ask.change ? ask.change(line) : ask.no?.()))
      .catch(() => {});
    return ON;
  };
  const sending = (ask: Ask, text: string, read: Afar | undefined): Promise<Heard> | Heard => {
    const word = sendWord(text);
    if (word === "yes") return run(ask, ask.yes);
    if (word === "no" || read?.kind === "no") return run(ask, ask.no);
    if (read?.kind === "later") return again("ask.later");
    if (read && read.kind !== "change" && read.kind !== "reply") return again("ask.send");
    // A question about it, or about something else: it waits on, and she answers.
    if (/[?？]\s*$/u.test(text)) return ON;
    return change(ask, text);
  };

  const line = async (text: string, at: number): Promise<Heard> => {
    // Written before she asked: it cannot be the answer.
    const waiting = [...puts.values()].filter((p) => p.message !== undefined && p.message < at);
    const front = waiting[0];
    if (!front) return ON;
    const codeOf = (ask: Ask) => puts.get(ask.id)?.code ?? 0;
    const list = waiting.map((p) => p.ask);
    const read = readAfar(text, options.lang(), list, codeOf);
    if (waiting.length > 1 && !(read?.kind === "yes" && read.ask.tier === 3)) {
      // Which one a yes is about cannot be told; anything else is a new line.
      return read || sendWord(text) ? again("ask.which") : ON;
    }
    const { ask } = front;
    if (sendsOut(front)) return sending(ask, text, read);
    switch (read?.kind) {
      case "yes":
        return run(ask, ask.yes);
      case "conversation":
        return run(ask, ask.conversation);
      case "no":
        return run(ask, ask.no);
      case "reply":
        return run(ask, () => ask.reply?.(read.line));
      case "later":
        return again("ask.later");
      case "change":
        return change(ask, read.line);
      case "again":
        return read.why === "unclear"
          ? again("ask.sayYes")
          : again("ask.number", { code: codeOf(ask) });
      default:
        return ON;
    }
  };

  const press = async (message: number, choice: string): Promise<boolean> => {
    const put = [...puts.values()].find((p) => p.message === message);
    if (!put) return false;
    if (choice === "yes") await run(put.ask, put.ask.yes);
    else if (choice === "no") await run(put.ask, put.ask.no);
    else if (choice === "whole" && put.mail) {
      await chat.send(mailLines(options.lang(), put.mail));
      await chat.edit(message, { choices: buttons(put) });
    }
    return true;
  };

  const off = asks.onChange(follow);
  follow();
  return { line, press, dispose: off };
}
