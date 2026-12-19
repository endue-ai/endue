/**
 * What a spoken turn with Eris uses on the desk (`talk.ts`). Her answer runs the same agentic loop
 * as a typed line, so its hand-offs are drawn too (ADR 0089), and its text reaches the turn as it
 * streams (ADR 0611). Her voice says a reply whole or as it streams, through endue AI while the mode
 * allows it (ADR 0515), else the desk's own; her manner can keep her quiet (soul text only). Her ack
 * comes from the same voices, and the times to her first sound are kept on this computer and
 * counted for how she does (ADR 0666).
 */
import type { Language } from "@endue-ai/bridge";
import { answerTiming } from "../attention/timing";
import { timeMetric } from "../metrics/count";
import type { ShellCtx } from "../shell/context";
import { answerSpoken } from "./ask-mount";
import { erisText } from "./copy";
import type { Errands } from "./errand";
import { haltIntent, STOP_ALL } from "./halt-intent";
import { wantsHelpers } from "./helper-intent";
import { herVoices } from "./her-voice";
import { keepLatency } from "./latency";
import { offerVoice } from "./local-voice";
import { mannerOf } from "./manner";
import { speaks, voiceIf } from "./mouth";
import { answerProgress } from "./progress-mount";
import type { TalkDeps } from "./talk-types";
import { controlTask } from "./task-control";
import type { Turns } from "./turn";

export interface AnswerParts {
  said: { began(spoken?: boolean): void };
  soul: { stop(now: number): void };
  turns: Pick<Turns, "begin">;
  errands: Pick<Errands, "step" | "finish">;
}

/** Her answer to a spoken line; `soFar` hears it while it streams. */
export function spokenAnswer(ctx: ShellCtx, parts: AnswerParts): TalkDeps["answer"] {
  const { said, soul, turns, errands } = parts;
  return async (text, soFar, voice, ...clock) => {
    // What she asked or offered, a line about her promises, or her timing (ADR 0621-0650, 0632); a
    // spoken number for a tier 3 question in the person's own voice only (ADR 0613).
    const answered = answerSpoken(ctx, text, voice) ?? answerTiming(ctx, text);
    if (answered) return { text: await answered };
    // A cut-in can go straight to Talk without passing through the hands-free grammar.
    // The halt event itself supplies the spoken report.
    if (haltIntent(text) === STOP_ALL) {
      await ctx.runtime.commands.run(STOP_ALL);
      return { text: "" };
    }
    // "2번 멈춰": one of her running tasks, stopped or told; the others go on (ADR 0728).
    const controlled = controlTask(ctx, text);
    if (controlled) return { text: await controlled };
    // "How far along?" while she works: answered, the work goes on (ADR 0670).
    const asked = answerProgress(ctx, text);
    if (asked) return { text: asked.line };
    if (wantsHelpers(text)) {
      await ctx.runtime.commands.run("desk.eris.helpers");
      return { text: erisText(ctx.store.get().lang, "helpers.title") };
    }
    said.began(true);
    soul.stop(ctx.ticker.now());
    const turn = turns.begin(text, [], true, ...clock);
    const hooks = {
      ...turn.hooks,
      answer: (so: string) => {
        turn.hooks.answer?.(so);
        soFar?.(so);
      },
    };
    try {
      const step = (s: Parameters<typeof errands.step>[0]) => {
        errands.step(s);
        turn.step(s);
      };
      const reply = await ctx.bridge.brain.say(text, step, undefined, hooks);
      turn.end(reply);
      return reply;
    } catch (error) {
      turn.end({ text: "", reason: "failed" });
      throw error;
    } finally {
      await errands.finish();
    }
  };
}

/** Her voices for spoken turns, the ear endue AI lends (`ear`), and `warm` for her acks. */
export function spokenVoice(ctx: ShellCtx, root: HTMLElement, signal: AbortSignal) {
  // The same voices as every other line of hers on this desk (ADR 0773).
  const voices = herVoices(ctx);
  const aloud = () => mannerOf(ctx.store.get()).voice;
  /** The local voice is offered as she says a reply aloud: the reply does not wait for it. */
  const offer = (lang: Language) => {
    const shell = root.closest<HTMLElement>(".shell") ?? root;
    if (ctx.bridge.voice) void offerVoice(ctx.bridge.voice, shell, lang, signal);
  };
  const log = keepLatency(ctx.bridge.storage);
  const deps: Pick<TalkDeps, "voice" | "voiceQueue" | "ack" | "measured"> = {
    voice: voiceIf(aloud, (text, lang) => {
      offer(lang);
      return voices.aloud(text, lang);
    }),
    voiceQueue: (lang) => {
      if (!speaks(lang) || !aloud()) return null;
      offer(lang);
      return voices.queue(lang);
    },
    ack: (lang) => (speaks(lang) && aloud() ? voices.acks.say(lang) : null),
    measured: (run) => {
      void log.add(run);
      // Her first sound, ack or answer, for how she does against 1 s (ADR 0666).
      const first = Math.min(run.ack ?? Infinity, run.answer ?? Infinity);
      if (Number.isFinite(first)) timeMetric(ctx, "first-sound", first);
    },
  };
  return {
    deps,
    ear: voices.ear,
    warm: (lang: Language) => void voices.acks.warm(lang),
  };
}
