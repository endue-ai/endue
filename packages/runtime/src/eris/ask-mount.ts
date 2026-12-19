/**
 * Eris asks, and the person answers in words (ADR 0621). She puts one question at a time: as her
 * caption, aloud while her voice is on, and on the HUD. A tier 3 question's number shows in the
 * caption and on the HUD, never aloud. The next typed or spoken line goes through `answerAsk`
 * first; a line that is no answer goes on to her unchanged. Nobody answers for an empty chair
 * (ADR 0500): the person is there for five minutes after their last input in the desk or their
 * last line, and away while the desk is out of sight; what waits meanwhile is asked once they are
 * back, after a word on how many wait. A call of the turn they started is asked at once; the rest
 * wait until she is idle and her manner lets her speak first (or the person spoke to her since).
 * Each question says how many more wait (ADR 0623). A spoken answer counts only within the answer
 * window after her question ends, never while she still says it; her own question heard back is
 * dropped, and her follow-up ear closes while she asks (`onAsking`). A typed answer counts any time.
 * While the person's voice is learned, a tier 3 number said aloud goes ahead only in that voice
 * (`ask-voice.ts`, ADR 0613); otherwise she asks for it typed. Her own send in the turn the person
 * started counts down instead while they are with her (ADR 0786): it goes ahead when the seconds
 * run out, a no stops it, and any other line holds it for its number.
 */
import type { BridgeClient, Language, NotifyLevel } from "@endue-ai/bridge";
import { countMetric } from "../metrics/count";
import { hubFor } from "../promise/hub";
import type { ShellCtx } from "../shell/context";
import type { Store } from "../shell/state";
import { watchApprovals } from "./ask-approvals";
import { watchHeld } from "./ask-held";
import { watchInput } from "./ask-input";
import { voiceGate } from "./ask-voice";
import { type Ask, asksFor, type Taken } from "./asks";
import { erisText } from "./copy";
import { herVoice } from "./her-voice";
import type { Hud } from "./hud";
import { hudFor } from "./hud-mount";
import { mannerOf, speakFirst } from "./manner";
import { voiceIf } from "./mouth";
import { answerOffer } from "./offer";
import { takeProtocol } from "./protocol-run";
import { mountVoicePrint } from "./voice-print";
import { directedLine } from "./worker-control";

/** Ask the question that waits again now; `approval` brings that call's question to the front. */
export const ASK_NOW = "desk.eris.ask-now";
/** The person counts as there this long after their last input or line (ADR 0500). */
export const PRESENT_MS = 5 * 60_000;
/** Seconds after her question ends in which a spoken answer counts (ADR 0623). */
export const ANSWER_WINDOW = "desk.eris.answer-window";
/** Her own question, heard back: most of a spoken line's words are the question's. */
const ECHO = 2 / 3;
const DND = "desk.notify.dnd";
const DND_ALLOWS = "desk.notify.dnd-allows";
const BUSY = new Set(["listening", "thinking", "speaking"]);
/** What answers a call: allowed (once or for the conversation) or denied, with or without more words. */
const ANSWERS = new Set<Taken["kind"]>(["yes", "conversation", "no", "change"]);

type Ctx = Pick<ShellCtx, "store" | "eris" | "bridge" | "runtime" | "ticker" | "wall">;
type Key = Parameters<typeof erisText>[1];

export interface AsksOptions {
  doc?: Document;
  /** Say a line aloud (her voice on this desk by default, ADR 0773); called only while it is on. */
  speak?: Parameters<typeof voiceIf>[1];
  /** Picks a tier 3 question's number (tests fix it). */
  random?: () => number;
  /** Where her questions show over other apps: the desk's HUD by default. */
  hud?: () => Pick<Hud, "shown"> | undefined;
}

type Answerer = (line: string, spoken: boolean, voice?: Int16Array) => Promise<string> | undefined;
const answerers = new WeakMap<object, Answerer>();
const askings = new WeakMap<object, Set<() => void>>();

/**
 * Read a line the person typed or said as the answer to her question: what she says back (empty
 * for her own question heard back, which is dropped), or undefined, at once, when no question is
 * in front or the line is no answer and goes on to her. `spoken` lines count only in the window;
 * `voice` is a spoken line's audio, for the voice check.
 */
export function answerAsk(
  ctx: { store: object },
  line: string,
  how: { spoken?: boolean; voice?: Int16Array } = {},
): Promise<string> | undefined {
  return answerers.get(ctx.store)?.(line, how.spoken === true, how.voice);
}

/** A spoken line answered on the desk, as `takeLine` answers a typed one (line-hooks.ts): her
 * question's answer counts only in its window (ADR 0623), then her offer's (ADR 0625), then a line
 * about her promises (ADR 0650), then a protocol's phrase, a teaching or a routine's name (ADR
 * 0622); undefined at once when it is none and is her next line. */
export const answerSpoken = (
  ctx: { store: Store; wall(): number },
  line: string,
  voice?: Int16Array,
) =>
  answerAsk(ctx, line, { spoken: true, voice }) ??
  answerOffer(ctx, line) ??
  hubFor(ctx.store).keeper?.answer(line) ??
  takeProtocol(ctx, line);

/** Hear each time she starts saying a question aloud: her follow-up ear closes then. */
export function onAsking(store: object, listener: () => void): () => void {
  const set = askings.get(store) ?? new Set();
  askings.set(store, set);
  set.add(listener);
  return () => set.delete(listener);
}

/** Whether `line` is mostly the words of `question`, as the ear hears her from the speaker. */
export function echoes(line: string, question: string): boolean {
  const plain = (text: string) =>
    text
      .toLowerCase()
      .replace(/[^\p{L}\p{N}\s]+/gu, " ")
      .trim();
  const [heard, asked] = [plain(line), plain(question)];
  const words = heard.split(/\s+/u).filter(Boolean);
  if (words.length >= 2) {
    const known = new Set(asked.split(/\s+/u));
    return words.filter((w) => known.has(w)).length >= words.length * ECHO;
  }
  // Chinese and Japanese go without spaces: by their characters. One other word is no echo.
  const chars = [...heard.replace(/\s+/gu, "")];
  if (chars.length < 3 || !/[぀-ヿ㐀-鿿]/u.test(heard)) return false;
  return chars.filter((c) => asked.includes(c)).length >= chars.length * ECHO;
}

export function mountAsks(
  ctx: Ctx,
  core: Pick<BridgeClient, "onEvent" | "call">,
  options: AsksOptions = {},
): () => void {
  const { store, ticker } = ctx;
  const settings = ctx.runtime.settings;
  const asks = asksFor(store);
  const doc = options.doc ?? (typeof document === "undefined" ? undefined : document);
  const lang = (): Language => store.get().lang;
  const t = (key: Key, params?: Record<string, string | number>) => erisText(lang(), key, params);
  const aloud = voiceIf(() => mannerOf(store.get()).voice, options.speak ?? herVoice(ctx));
  const hud = options.hud ?? (() => hudFor(store));
  const dnd = () => ({
    on: settings.get<boolean>(DND, false) === true,
    allows: settings.get<NotifyLevel[]>(DND_ALLOWS, ["error"]) ?? [],
  });

  let last = ticker.now();
  /** Questions waited while the person was away: the first one back says how many. */
  let missed = false;
  /** She was spoken to since she last asked: a quiet manner still asks then. */
  let addressed = false;
  /** Replies she has not said yet: the next question waits for them. */
  let answering = 0;
  /** Her question is being said aloud now; `spoke` counts them, so an old one's end is ignored. */
  let speaking = false;
  let spoke = 0;
  /** Until when a spoken answer counts. */
  let window = 0;
  const open = () => {
    const seconds = Number(settings.get<number>(ANSWER_WINDOW, 10));
    window = ticker.now() + Math.min(60, Math.max(5, seconds || 10)) * 1000;
  };
  const visible = () => doc?.visibilityState !== "hidden";
  const present = () => visible() && ticker.now() - last < PRESENT_MS;
  /** They spoke or typed to her lately, wherever they look: her HUD shows over other apps. */
  const engaged = () => ticker.now() - last < PRESENT_MS;
  const mayAsk = (ask: Ask) => {
    if (ask.urgent) return true;
    if (!present()) {
      missed = true;
      return false;
    }
    if (BUSY.has(store.get().eris.state)) return false;
    const kind = ask.kind === "input" ? "input" : "held";
    return addressed || speakFirst(kind, mannerOf(store.get()), dnd()) === "say";
  };
  const captionOf = (line: string, code?: number) =>
    code ? `${line} ${t("ask.code", { code })}` : line;
  const lineOf = (ask: Ask, pausing?: boolean) => (pausing && ask.pause?.line) || ask.line;
  /** The question in front, on screen again (caption and HUD), not aloud. */
  const reshow = () => {
    const front = asks.asked();
    if (!front) return;
    const caption = captionOf(lineOf(front.ask, front.pausing), front.code);
    ctx.eris.say(caption);
    hud()?.shown(caption, "asking");
    open();
  };
  /** Put `ask` in front of the person, after `opening` (how many wait, on coming back). */
  const putAsk = (ask: Ask, opening = "") => {
    addressed = false;
    const pausing = ask.pause !== undefined && engaged();
    const code = asks.put(ask, options.random, pausing);
    const line = lineOf(ask, pausing);
    const others = asks.list().length - 1;
    const more = !opening && others > 0 ? ` ${t("ask.more", { count: others })}` : "";
    const caption = `${opening}${captionOf(line, code)}${more}`;
    ctx.eris.say(caption);
    const speech = aloud(`${opening}${line}${code ? ` ${t("ask.sayCode")}` : ""}${more}`, lang());
    hud()?.shown(caption, "asking");
    const mine = ++spoke;
    speaking = speech !== null;
    if (!speech) {
      open();
      return countdown(ask);
    }
    for (const listener of [...(askings.get(store) ?? [])]) listener();
    void speech.done
      .catch(() => {})
      .then(() => {
        if (mine !== spoke) return;
        speaking = false;
        open();
        countdown(ask);
      });
  };
  /** Her send goes ahead once its seconds run out after she said it, if it still counts down. */
  let counting = 0;
  const countdown = (ask: Ask) => {
    const front = asks.asked();
    if (!ask.pause || front?.ask.id !== ask.id || !front.pausing) return;
    const mine = ++counting;
    ticker.after(ask.pause.seconds * 1000, () => {
      const taken = mine === counting ? asks.settle(ask.id) : undefined;
      void (taken && answered(handle(taken)))?.then((text) => {
        ctx.eris.say(text);
        aloud(text, lang());
      });
    });
  };
  const put = () => {
    if (asks.asked() || answering > 0) return;
    const ask = asks.next(ticker.now());
    if (!ask || !mayAsk(ask)) return;
    const count = asks.list().length;
    const opening = missed && count > 1 ? `${t("ask.back", { count })} ` : "";
    missed = false;
    putAsk(ask, opening);
  };
  let timer: (() => void) | undefined;
  /** A question put off comes back at its time. */
  const wake = () => {
    timer?.();
    const at = asks.nextAfter();
    timer =
      at === undefined
        ? undefined
        : ticker.after(Math.max(0, at - ticker.now()) + 1, () => {
            timer = undefined;
            put();
            wake();
          });
  };

  const handle = (taken: Taken): Promise<string> | undefined => {
    const run = (act: () => unknown, key: Key, said?: string) =>
      Promise.resolve()
        .then(act)
        .then(
          () => said ?? t(key),
          () => t("ask.failed"),
        );
    const { replies } = taken.ask;
    switch (taken.kind) {
      case "yes":
        return run(() => taken.ask.yes?.(), "ask.yes", replies?.yes);
      case "conversation":
        return run(() => taken.ask.conversation?.(), "ask.yes");
      case "all": {
        const count = taken.asks.length;
        return Promise.allSettled(taken.asks.map((a) => Promise.resolve().then(() => a.yes?.())))
          .then((ends) => ends.every((end) => end.status === "fulfilled"))
          .then((ok) => (ok ? t("ask.all", { count }) : t("ask.failed")));
      }
      case "no":
        return run(() => taken.ask.no?.(), "ask.no", replies?.no);
      case "reply":
        return run(() => taken.ask.reply?.(taken.line), "ask.sent");
      case "later":
        wake();
        return Promise.resolve(t("ask.later"));
      case "change":
        // Her call is denied; the line itself goes on to her as her next line.
        void Promise.resolve()
          .then(() => taken.ask.change?.(taken.line))
          .catch(() => {});
        return undefined;
      default:
        return Promise.resolve(
          t(
            taken.why === "unclear"
              ? "ask.unclear"
              : taken.why === "wrong"
                ? "ask.wrongNumber"
                : taken.why === "all"
                  ? "ask.allNumber"
                  : "ask.number",
          ),
        );
    }
  };
  /** Each call answered in words, or a tier 3 one by its number (ADR 0666); a task's input is none. */
  const tally = (taken: Taken, code?: number) => {
    const answered = taken.kind === "all" ? taken.asks : ANSWERS.has(taken.kind) ? [taken.ask] : [];
    const calls = answered.filter((a) => a.kind !== "input").length;
    if (calls === 0) return;
    const name = code && taken.kind === "yes" ? "approval.number" : "approval.words";
    countMetric(ctx, name, calls);
  };
  const gate = voiceGate(() => ctx.bridge.audio?.speaker, core);
  const answer = (line: string, spoken: boolean, voice?: Int16Array) => {
    const front = asks.asked();
    // A countdown hears a spoken line even over her: a stop must never wait for her to finish.
    if (spoken && front && !front.pausing) {
      const listening = speaking || ticker.now() <= window;
      if (listening && echoes(line, front.ask.line)) return Promise.resolve("");
      if (!listening || speaking) return undefined;
    }
    last = ticker.now();
    if (!spoken || !front || !gate.wants(front, line, lang())) return take(line);
    // The number said aloud: only in the person's own voice, else typed (ADR 0613).
    return gate.confirm(voice).then((same) => (same ? (take(line) ?? "") : t("ask.typeNumber")));
  };
  const take = (line: string): Promise<string> | undefined => {
    const front = asks.asked();
    const directed = directedLine(line);
    const taken = directed ? undefined : asks.take(line, lang(), ticker.now());
    if (front?.pausing && (!taken || taken.kind === "again")) {
      // Any line that is no answer, or an unclear one, holds her send: it waits for its number.
      counting += 1;
      asks.put(front.ask, options.random);
      if (directed) return undefined;
      return answered(Promise.resolve(t("ask.paused")));
    }
    if (!taken) {
      if (asks.list().length > 0) addressed = true;
      return undefined;
    }
    tally(taken, front?.code);
    return answered(handle(taken));
  };
  /** Her reply to an answer; the next question waits for it, then the one in front shows again. */
  const answered = (reply: Promise<string> | undefined) => {
    if (!reply) return undefined;
    answering += 1;
    void reply.finally(() => {
      answering -= 1;
      ticker.after(0, () => (asks.asked() ? reshow() : put()));
    });
    return reply;
  };
  answerers.set(store, answer);

  const input = () => {
    last = ticker.now();
    put();
  };
  const sight = () => {
    if (visible()) input();
    else if (asks.list().length > 0) missed = true;
  };
  for (const kind of ["keydown", "pointerdown"] as const)
    doc?.addEventListener(kind, input, { capture: true, passive: true });
  doc?.addEventListener("visibilitychange", sight);

  const offs = [
    asks.onChange(() => put()),
    store.watch(
      (s) => s.eris.state,
      () => put(),
    ),
    settings.onChange((keys) => {
      if (keys.includes(DND)) put();
    }),
    watchApprovals(ctx, core, asks),
    watchHeld(ctx, core, asks),
    watchInput(ctx, core, asks),
    mountVoicePrint(ctx, core),
    ctx.runtime.commands.define(ASK_NOW, {
      title: () => t("ask.now"),
      owner: "desk",
      keywords: ["eris", "approval", "ask", "에리스", "승인", "질문"],
      run: (args) => {
        const approval = (args as { approval?: unknown } | undefined)?.approval;
        const target =
          typeof approval === "string"
            ? asks.list().find((a) => a.id === `approval:${approval}`)
            : (asks.asked()?.ask ?? asks.next(ticker.now()));
        if (target) putAsk(target);
        return { asked: target !== undefined };
      },
    }),
  ];
  put();
  return () => {
    timer?.();
    for (const off of offs) off();
    for (const kind of ["keydown", "pointerdown"] as const)
      doc?.removeEventListener(kind, input, { capture: true });
    doc?.removeEventListener("visibilitychange", sight);
    if (answerers.get(store) === answer) answerers.delete(store);
  };
}
