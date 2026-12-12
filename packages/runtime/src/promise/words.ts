/**
 * What a line asks of Eris's promises (ADR 0650), read without a model in Korean and English: a
 * timer ("5분 타이머"), a reminder at a time ("10분 뒤에 빨래 꺼내라고 알려줘", "remind me at 3pm to
 * call mom") or when something happens ("회의 끝나면 말해줘", "돌아오면", "작업 끝나면"), and what
 * is asked of one that runs: the time left, cancel, put off, the list, and an OS reminder too ("할
 * 일에도 넣어줘"). A line about something else, or one whose subject is only "this" (which the
 * conversation knows and this reader does not), is not read here and goes on to the brain.
 */
import type { PledgeEvent } from "./types";
import { type DayTimes, lengthOf, whenOf } from "./when";

export type Said =
  | { ask: "timer"; ms: number; about: string; todo: boolean }
  | { ask: "remind"; at: number; relative: boolean; about: string; todo: boolean; again: boolean }
  | { ask: "on"; on: Exclude<PledgeEvent, "file">; about: string; match?: string; todo: boolean }
  | { ask: "left" }
  | { ask: "cancel"; kind?: "timer" | "reminder"; bare: boolean }
  | { ask: "postpone"; ms: number }
  | { ask: "list" }
  | { ask: "todo" };

/** "10분 미뤄" without a length puts it off this long. */
export const DEFAULT_POSTPONE_MS = 10 * 60_000;

const REMIND =
  /(?:알려\s*(?:줘|주세요|줄래요?|줘요)|말해\s*(?:줘|주세요|줘요)|얘기해\s*줘|이야기해\s*줘|깨워\s*(?:줘|주세요)|상기시켜\s*줘|리마인드\s*해\s*줘|(?:다시\s*)?물어\s*봐(?:\s*줘)?|(?<=(?:라고|다고)\s*)해\s*(?:줘|주세요)|챙겨\s*줘|(?:알림|알람)\s*(?:을\s*|좀\s*)?(?:설정해|맞춰|해)\s*(?:줘|주세요)?)|\b(?:remind me|tell me|let me know|ping me|wake me(?: up)?|alert me|ask me(?: again)?)\b/iu;
const TIMER = /타이머|\btimer\b/iu;
const TIMER_WORDS =
  /(?:짜리)?\s*타이머\s*(?:를\s*|좀\s*)?(?:맞춰|설정해|시작해|켜|해)?\s*(?:줘|주세요)?|\b(?:set|start)\s+(?:a\s+)?timer(?:\s+for)?|\btimer(?:\s+for)?/giu;
const TODO =
  /할\s*일(?:에|로)?(?:도)?\s*(?:넣어|추가해|등록해)\s*(?:줘|주세요)?|미리\s*알림(?:에|으로)?(?:도)?\s*(?:넣어|추가해)\s*(?:줘|주세요)?|\b(?:and\s+)?(?:add it to|put it in) (?:my )?(?:reminders|to-?dos?|tasks)\b/iu;
const EVENTS: { on: Exclude<PledgeEvent, "file">; re: RegExp }[] = [
  {
    on: "meeting-end",
    re: /(?:회의|미팅|통화|콜|화상\s*회의|줌)\s*(?:이|가)?\s*끝나(?:면|고\s*나면)|\b(?:when|after)\s+(?:the\s+|my\s+|this\s+)?(?:meeting|call)\s+(?:ends|is over|finishes)\b/iu,
  },
  {
    on: "back",
    re: /(?:내가\s*|제가\s*)?(?:자리에\s*)?(?:돌아오면|돌아와서|돌아오시면|들어오면|복귀하면|자리에\s*오면)|\bwhen I(?:'m| am| get| come)? back\b|\bwhen I return\b/iu,
  },
  {
    on: "run-end",
    re: /(작업|일|빌드|테스트|실행|런|에이전트|클로드\s*코드|코덱스|배포|다운로드)\s*(?:이|가)?\s*(?:다\s*)?(?:끝나면|끝나고\s*나면|완료되면|되면)|\bwhen (?:the |my )?(build|tests?|run|job|task|agent|claude code|codex|deploy(?:ment)?|download)\s+(?:ends|is done|finishes|completes)\b/iu,
  },
];
/** Words that name what a run is, not just "the work". */
const RUN_MATCH: Record<string, string> = {
  빌드: "build",
  테스트: "test",
  "클로드 코드": "claude",
  클로드코드: "claude",
  코덱스: "codex",
  배포: "deploy",
  다운로드: "download",
  build: "build",
  test: "test",
  tests: "test",
  "claude code": "claude",
  codex: "codex",
  deploy: "deploy",
  deployment: "deploy",
  download: "download",
};
const LEFT =
  /(?:얼마|몇\s*분|몇\s*초|몇\s*시간)\s*(?:나\s*)?남았|남은\s*시간|타이머\s*(?:얼마|몇)|\bhow (?:much (?:time )?|long )(?:is )?left\b|\btime left\b/iu;
const CANCEL =
  /(타이머|알림|알람|약속|리마인더)\s*(?:을|를|도)?\s*(?:다\s*)?(?:취소|꺼|끄|없애|지워|중지)|\b(?:cancel|stop|delete)\s+(?:the\s+|my\s+|that\s+)?(timer|reminder|alarm)s?\b/iu;
const BARE_CANCEL =
  /^(?:그거\s*|방금\s*(?:거|것)\s*)?취소(?:해|해줘|해\s*줘|해요|할게|요)?$|^cancel(?: that| it)?$/iu;
const POSTPONE =
  /미뤄|미루|연장|늦춰|만\s*더|더\s*(?:줘|주세요)|\bsnooze\b|\bpostpone\b|\bpush it\b|\bmore minutes?\b/iu;
const LIST =
  /(?:타이머|알림|약속|리마인더)\s*(?:뭐|뭐뭐|목록|몇\s*개|있어|보여)|\bwhat (?:timers|reminders)\b|\blist (?:my )?(?:timers|reminders)\b/iu;
/** What may stand beside a postpone that names the promise and nothing else. */
const POSTPONE_FILLER =
  /(?:타이머|알림|알람|약속|그거|이거|그것|이것)(?:을|를|은|는|도)?|\b(?:the|it|that|timer|reminder|alarm|for|by)\b|줘|주세요|[,]/giu;
/** Words that only point at something said before. */
const POINTING = /^(?:이거|이것|그거|그것|저거|이걸|그걸|that|this|it)$/iu;
const AGAIN = /(?:^|\s)다시(?:\s|$)|\bagain\b/iu;

/** Lowercase-free tidy: punctuation and doubled spaces out. */
const tidy = (text: string): string =>
  text
    .replace(/[.!?~…。！？]+$/gu, "")
    .replace(/\s+/gu, " ")
    .trim();

/** What is left of `text` once `spans` are taken out, without dangling particles or fillers. */
function rest(text: string, spans: (string | undefined)[]): string {
  let left = text;
  for (const span of spans) if (span) left = left.replace(span, " ");
  return left
    .replace(/(?:^|\s)(?:좀|제발|나한테|저한테|나에게|저에게|please|me)(?=\s|$)/giu, " ")
    .replace(/\s+/gu, " ")
    .trim()
    .replace(/^(?:에|에게|한테|to|for|that|about|,)\s+/iu, "")
    .replace(/^(?:에|,)$/u, "")
    .replace(/\s*(?:and|그리고|,)$/iu, "")
    .trim();
}

/** What `line` asks of her promises, or undefined when it is not about one. */
export function saidOf(line: string, now: number, times: DayTimes): Said | undefined {
  const text = tidy(line);
  if (!text || text.length > 160) return undefined;
  if (LEFT.test(text)) return { ask: "left" };
  const cancel = CANCEL.exec(text);
  if (cancel) {
    const word = (cancel[1] ?? cancel[2] ?? "").toLowerCase();
    const kind = word === "타이머" || word === "timer" ? "timer" : "reminder";
    return { ask: "cancel", kind, bare: false };
  }
  if (BARE_CANCEL.test(text)) return { ask: "cancel", bare: true };
  if (LIST.test(text)) return { ask: "list" };
  const todo = TODO.exec(text);
  const timer = TIMER.test(text);
  const postpone = POSTPONE.exec(text);
  if (postpone && !timer && !REMIND.test(text)) {
    // "회의 10분 미뤄" moves a meeting, not a promise: only the promise itself may be named.
    const length = lengthOf(text);
    const named = rest(text, [length?.span, postpone[0]]).replace(POSTPONE_FILLER, " ").trim();
    if (named) return undefined;
    return { ask: "postpone", ms: length?.ms ?? DEFAULT_POSTPONE_MS };
  }
  if (timer) {
    const length = lengthOf(text);
    if (!length) return undefined;
    const about = rest(text, [length.span, todo?.[0]]).replace(TIMER_WORDS, " ");
    return { ask: "timer", ms: length.ms, about: rest(about, []), todo: !!todo };
  }
  const remind = REMIND.exec(text);
  if (!remind) return todo && rest(text, [todo[0]]) === "" ? { ask: "todo" } : undefined;
  for (const { on, re } of EVENTS) {
    const event = re.exec(text);
    if (!event) continue;
    const about = rest(text, [event[0], remind[0], todo?.[0]]);
    if (POINTING.test(about)) return undefined;
    const noun = (event[1] ?? event[2] ?? "").toLowerCase().replace(/\s+/gu, " ");
    const match = RUN_MATCH[noun];
    return { ask: "on", on, about, todo: !!todo, ...(match ? { match } : {}) };
  }
  const when = whenOf(text, now, times);
  if (!when) return undefined;
  const again = AGAIN.test(text);
  const about = rest(text, [when.span, remind[0], todo?.[0]]).replace(AGAIN, " ").trim();
  if (POINTING.test(about)) return undefined;
  return { ask: "remind", at: when.at, relative: when.relative, about, todo: !!todo, again };
}
