/**
 * Eris asks, and the person answers in words (ADR 0621). She puts one question at a time: as her
 * caption, aloud while her voice is on, and on the HUD. A tier 3 question's number shows in the
 * caption and on the HUD, never aloud. The next typed or spoken line goes through `answerAsk`
 * first; a line that is no answer goes on to her unchanged. Nobody answers for an empty chair
 * (ADR 0500): the person is there for five minutes after their last input in the desk or their
 * last line, and away while the desk is out of sight; what waits meanwhile is asked once they are
 * back, after a word on how many wait. A call of the turn they started is asked at once; the rest
 * wait until she is idle and her manner lets her speak first (or the person spoke to her since).
 */
import type { BridgeClient, Language, NotifyLevel } from "@endue-ai/bridge";
import type { ShellCtx } from "../shell/context";
import { watchApprovals } from "./ask-approvals";
import { watchHeld } from "./ask-held";
import { watchInput } from "./ask-input";
import { type Ask, asksFor, type Taken } from "./asks";
import { erisText } from "./copy";
import type { Hud } from "./hud";
import { hudFor } from "./hud-mount";
import { replyVoice } from "./local-voice";
import { mannerOf, speakFirst } from "./manner";
import { voiceIf } from "./mouth";

/** Ask the question that waits again now; `approval` brings that call's question to the front. */
export const ASK_NOW = "desk.eris.ask-now";
/** The person counts as there this long after their last input or line (ADR 0500). */
export const PRESENT_MS = 5 * 60_000;
const DND = "desk.notify.dnd";
const DND_ALLOWS = "desk.notify.dnd-allows";
const BUSY = new Set(["listening", "thinking", "speaking"]);

type Ctx = Pick<ShellCtx, "store" | "eris" | "bridge" | "runtime" | "ticker">;
type Key = Parameters<typeof erisText>[1];

export interface AsksOptions {
  doc?: Document;
  /** Say a line aloud (the desk's voice by default); called only while her voice is on. */
  speak?: Parameters<typeof voiceIf>[1];
  /** Picks a tier 3 question's number (tests fix it). */
  random?: () => number;
  /** Where her questions show over other apps: the desk's HUD by default. */
  hud?: () => Pick<Hud, "shown"> | undefined;
}

const answerers = new WeakMap<object, (line: string) => Promise<string> | undefined>();

/**
 * Read a line the person typed or said as the answer to her question: what she says back, or
 * undefined, at once, when no question is in front or the line is no answer and goes on to her.
 */
export function answerAsk(ctx: { store: object }, line: string): Promise<string> | undefined {
  return answerers.get(ctx.store)?.(line);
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
  const aloud = voiceIf(
    () => mannerOf(store.get()).voice,
    options.speak ?? replyVoice(ctx.bridge.voice),
  );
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
  const visible = () => doc?.visibilityState !== "hidden";
  const present = () => visible() && ticker.now() - last < PRESENT_MS;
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
  const captionOf = (ask: Ask, code?: number) =>
    code ? `${ask.line} ${t("ask.code", { code })}` : ask.line;
  /** The question in front, on screen again (caption and HUD), not aloud. */
  const reshow = () => {
    const front = asks.asked();
    if (!front) return;
    const caption = captionOf(front.ask, front.code);
    ctx.eris.say(caption);
    hud()?.shown(caption, "asking");
  };
  /** Put `ask` in front of the person, after `opening` (how many wait, on coming back). */
  const putAsk = (ask: Ask, opening = "") => {
    addressed = false;
    const code = asks.put(ask, options.random);
    const caption = `${opening}${captionOf(ask, code)}`;
    ctx.eris.say(caption);
    aloud(`${opening}${ask.line}${code ? ` ${t("ask.sayCode")}` : ""}`, lang());
    hud()?.shown(caption, "asking");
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
    const run = (act: () => unknown, key: Key) =>
      Promise.resolve()
        .then(act)
        .then(
          () => t(key),
          () => t("ask.failed"),
        );
    switch (taken.kind) {
      case "yes":
        return run(() => taken.ask.yes?.(), "ask.yes");
      case "no":
        return run(() => taken.ask.no?.(), "ask.no");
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
                : "ask.number",
          ),
        );
    }
  };
  const answer = (line: string): Promise<string> | undefined => {
    last = ticker.now();
    const taken = asks.take(line, lang(), ticker.now());
    if (!taken) {
      if (asks.list().length > 0) addressed = true;
      return undefined;
    }
    const reply = handle(taken);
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
