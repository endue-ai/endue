/**
 * "나에 대해 뭘 알아?" on the desk, without a brain (ADR 0667): at most two sentences naming what
 * she keeps by count, never a fact read aloud (speakers may be shared), and Settings opened at
 * What Eris keeps. `answerOnHerOwn` is the one place a typed or spoken line about Eris herself is
 * answered: this, then how she did (`metrics/answer.ts`, ADR 0666).
 */
import type { Language } from "@endue-ai/bridge";
import { answerAboutHerself } from "../metrics/answer";
import type { MetricsCtx } from "../metrics/count";
import { type KeepsKey, keepsText } from "./copy";
import type { KeepState } from "./read";
import type { KeepId } from "./registry";

// Whole lines, as they are said (case, spaces and punctuation taken out).
const ABOUT_ME = [
  "나에대해뭘알아",
  "나에대해뭐알아",
  "나에대해뭘알고있어",
  "나에대해뭘알고있니",
  "나에대해무엇을알아",
  "나에대해어떤걸알아",
  "나에대해아는거말해줘",
  "나에대해뭘기억해",
  "나에대해뭘기억하고있어",
  "내정보뭐가있어",
  "whatdoyouknowaboutme",
  "whatdoyourememberaboutme",
  "whatdoyoukeepaboutme",
  "whatdoyouhaveonme",
  "私について何を知ってる",
  "私について何を知っていますか",
  "私のこと何を知ってる",
  "私について何を覚えてる",
  "你知道我什么",
  "关于我你知道什么",
  "你对我了解多少",
  "你记得我什么",
  "quesais-tudemoi",
  "qu'est-cequetusaisdemoi",
  "quesavez-vousdemoi",
  "qu'est-cequeturetiensdemoi",
  "wasweißtduübermich",
  "wasweißtduvonmir",
  "wasmerkstdudirübermich",
];

const plain = (text: string) =>
  text
    .toLowerCase()
    .replace(/[’‘]/g, "'")
    .replace(/[.!?,。！？，、「」"“”«»]/g, "")
    .replace(/\s+/g, "");
const ABOUT = new Set(ABOUT_ME.map(plain));

/** Whether a line asks what she knows about the person. */
export const asksAboutMe = (text: string): boolean => ABOUT.has(plain(text));

/** The stores named first, in this order, when they hold anything. */
const NAMED: readonly KeepId[] = [
  "facts",
  "conversations",
  "episodes",
  "lessons",
  "delegations",
  "shortcuts",
  "protocols",
  "words",
  "ways",
  "phones",
  "messenger",
  "friends",
];

/** At most two sentences about what she keeps: up to three stores by count. */
export function aboutMeLine(lang: Language, states: readonly KeepState[]): string {
  const named = NAMED.flatMap((id) => {
    const count = states.find((s) => s.id === id)?.count ?? 0;
    return count > 0 ? [keepsText(lang, `count.${id}` as KeepsKey, { count })] : [];
  }).slice(0, 3);
  if (!named.length) return keepsText(lang, "answer.little");
  const list = new Intl.ListFormat(lang, { type: "conjunction" }).format(named);
  return keepsText(lang, "answer.some", { list });
}

type Answerer = (line: string) => Promise<string> | undefined;
const answerers = new WeakMap<object, Answerer>();

/** Where `mountKeeps` answers for a desk, by its store. */
export function setAboutMe(store: object, answer: Answerer): () => void {
  answerers.set(store, answer);
  return () => answerers.delete(store);
}

/** The answer to "나에 대해 뭘 알아?" on a desk that mounted its keeps; undefined otherwise. */
export function answerAboutMe(ctx: { store: object }, line: string): Promise<string> | undefined {
  if (!asksAboutMe(line)) return undefined;
  return answerers.get(ctx.store)?.(line);
}

/** A line about Eris herself, answered on the desk: what she keeps, or how she did. */
export function answerOnHerOwn(
  ctx: MetricsCtx & { store: { get(): { lang: Language } } },
  line: string,
): Promise<string> | undefined {
  return answerAboutMe(ctx, line) ?? answerAboutHerself(ctx, line);
}
