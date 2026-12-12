/**
 * Her timing, answered in words (ADR 0632). Right after she spoke first, "그땐 말하지 마" / "not now"
 * (and the like in the desk's six languages) keeps a timing note with the moment she spoke in, and
 * she says in one line that she will wait at such moments; the core then holds her there (`asked`).
 * "왜 지금 말했어?" / "why now?" answers from the state she spoke in: what was clear, what this
 * computer cannot tell, or that it was urgent. Any other line, or one long after she spoke, goes on
 * to Eris. An offer she made is answered first (`answerOffer`), so "not now" to an offer is "later".
 */
import type { AttentionSignal, Language } from "@endue-ai/bridge";
import { countMetric, type MetricsCtx } from "../metrics/count";
import type { Store } from "../shell/state";
import { type AttentionCopy, attentionText, signalText } from "./copy";
import { SIGNALS } from "./settings";
import type { Attention, Spoken } from "./state";

/** How long after she spoke first "not now" is about that line. */
export const TIMING_MS = 2 * 60_000;
/** How long after she spoke first "why now?" is about that line. */
export const WHY_MS = 10 * 60_000;

export type Timing = "not-now" | "why-now";

// Korean, Japanese and Chinese are read with the spaces taken out; the rest word by word.
const JOINED: [Timing, RegExp][] = [
  [
    "not-now",
    /^(그땐|그때는|그럴땐|그럴때는|이럴땐|이럴때는|아까는|지금은|지금)?(말하지마|말하지마요|말하지말아|말하지말아줘|말하지말아요|말걸지마|말걸지마요|말걸지말아줘|말시키지마|끼어들지마|방해하지마)(세요)?$/u,
  ],
  [
    "not-now",
    /^(今は|いまは|その時は|そういう時は)?(話さないで|話しかけないで|しゃべらないで)(ください)?$/u,
  ],
  ["not-now", /^(现在|那时候|这种时候)?(别说话|不要说话|别打扰我|别跟我说话|先别说)$/u],
  [
    "why-now",
    /^(왜|어째서)(지금|그때|방금)?(말했어|말했어요|말한거야|말했니|얘기했어|얘기했어요|말걸었어|말을걸었어)$/u,
  ],
  ["why-now", /^(なんで|なぜ|どうして)(今|いま)?(言ったの|話したの|話しかけたの)$/u],
  ["why-now", /^(为什么|干嘛)(现在)?(说|跟我说|说这个|告诉我)$/u],
];
const WORDS: [Timing, RegExp][] = [
  [
    "not-now",
    /^(please )?(not now|not then|not at a time like this|don'?t (talk|speak|interrupt)( to me)? (now|then|right now)|not while i'?m (busy|working|typing))( please)?$/u,
  ],
  ["not-now", /^(pas maintenant|pas à ce moment là|ne me parle pas maintenant)( s'il te plaît)?$/u],
  ["not-now", /^(nicht jetzt|jetzt nicht|sprich jetzt nicht)( bitte)?$/u],
  [
    "why-now",
    /^why (now|then|did you (say|tell me) (that|this)( now)?|did you speak( now)?|did you interrupt( me)?)$/u,
  ],
  ["why-now", /^pourquoi (maintenant|tu (me )?dis ça maintenant|tu m'as parlé)$/u],
  ["why-now", /^warum (jetzt|sagst du das jetzt|hast du das (jetzt )?gesagt)$/u],
];

/** Whether `line` says "not now" or asks "why now?". */
export function timingOf(line: string): Timing | undefined {
  const text = line
    .toLowerCase()
    .replace(/[’`]/gu, "'")
    .replace(/[.,!?~…。！？、，]+/gu, " ")
    .replace(/\s+/gu, " ")
    .trim();
  if (!text) return undefined;
  const joined = text.replace(/\s/gu, "");
  return (
    JOINED.find(([, re]) => re.test(joined))?.[0] ?? WORDS.find(([, re]) => re.test(text))?.[0]
  );
}

/** Signals that tell nothing of the moment: idle holds nothing, asked is her notes themselves. */
const QUIET: readonly AttentionSignal[] = ["idle", "asked"];

/** Why she spoke when she did, from the state she spoke in. */
export function whyText(lang: Language, spoken: Spoken): string {
  const { state } = spoken;
  const list = (signals: AttentionSignal[], name: (s: AttentionSignal) => string) =>
    signals.map(name).join(", ");
  const held = state.active.filter((s) => !QUIET.includes(s));
  if (held.length > 0)
    return attentionText(lang, "timing.why.held", { held: list(held, (s) => signalText(lang, s)) });
  const clear = SIGNALS.filter((s) => !QUIET.includes(s) && !state.unknown.includes(s));
  const why =
    clear.length > 0
      ? attentionText(lang, "timing.why", {
          clear: list(clear, (s) => attentionText(lang, `clear.${s}` as AttentionCopy)),
        })
      : attentionText(lang, "timing.why.blind");
  const unknown = state.unknown.filter((s) => !QUIET.includes(s));
  if (unknown.length === 0) return why;
  const blind = list(unknown, (s) => signalText(lang, s));
  return `${why} ${attentionText(lang, "timing.why.unknown", { unknown: blind })}`;
}

export interface TimingCtx extends Partial<Pick<MetricsCtx, "bridge" | "runtime">> {
  attention?: Attention;
  store: Store;
  wall(): number;
}

/**
 * Read a line the person typed or said as about her timing: what she says back, or undefined, at
 * once, when it is not, or she said nothing first lately, and the line goes on to Eris.
 */
export function answerTiming(ctx: TimingCtx, line: string): Promise<string> | undefined {
  const attention = ctx.attention;
  const spoken = attention?.lastSpoken();
  if (!attention || !spoken) return undefined;
  const timing = timingOf(line);
  if (!timing) return undefined;
  const lang: Language = ctx.store.get().lang;
  const since = ctx.wall() - spoken.at;
  if (timing === "why-now")
    return since <= WHY_MS ? Promise.resolve(whyText(lang, spoken)) : undefined;
  if (since > TIMING_MS) return undefined;
  if (ctx.bridge?.storage && ctx.runtime?.settings) countMetric(ctx as MetricsCtx, "timing.note");
  return attention.note(spoken.at, spoken.line).then(
    () => attentionText(lang, "timing.noted"),
    () => attentionText(lang, "timing.failed"),
  );
}
