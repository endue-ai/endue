/**
 * A line that names one of her running tasks (ADR 0728): "2번 멈춰", "두 번째 거 그만", "메일 거
 * 취소해", "그거 어디까지 했어?", "stop task 2", "how is the mail one going?". It names the task by
 * its number, by "that one" (the newest), or by words of what was asked; and it stops it or asks
 * how it stands. Read without a model, in Korean and English for now; a line it cannot read, or
 * one longer than a few words, is a line for her as before. "Stop everything" stays `halt-intent`.
 */

export type TaskAct = "stop" | "status";
/** A task by its number, a part of a split one by both ("2-1", ADR 0781), the newest, or words. */
export type TaskTarget = { n: number; part?: number } | { last: true } | { words: string[] };
export interface TaskIntent {
  act: TaskAct;
  target: TaskTarget;
}

/** The longest line, in words, read as one about a task. */
export const MAX_WORDS = 7;

/** Words that stop a task: the line ends with one (Korean) or starts with one (English). */
const STOP_END = new Set(
  "멈춰 멈춰줘 멈춰라 멈춰요 그만 그만해 그만해줘 그만해요 취소 취소해 취소해줘 취소해요 중지 중지해 중지해줘 중단 중단해 중단해줘 꺼 꺼줘".split(
    " ",
  ),
);
const STOP_START = new Set(["stop", "cancel", "halt", "end"]);
/** What asks how a task stands. */
const STATUS = [
  "어디까지",
  "어떻게 돼",
  "어떻게 됐",
  "어떻게 되고",
  "진행 상황",
  "진행상황",
  "얼마나 됐",
  "how far",
  "how is",
  "how's",
  "where is",
  "status of",
  "progress of",
];
/** Words that say a task is meant, and questions only a task is asked. */
const POINTS = ["task", "one", "job", "작업", "작업은", "작업이", "거", "건"];
const PROGRESS = [
  "어디까지",
  "어떻게 됐",
  "진행 상황",
  "진행상황",
  "얼마나 됐",
  "how far",
  "status of",
  "progress of",
];
/** Words that only point: the task, that one, a particle. */
const FILLER = new Set(
  "작업 작업을 작업은 작업이 거 거를 걸 것 것을 일 일을 좀 이 그 저 했어 했어? 하고 있어 됐어 돼 the a one task job it that is going on of with please"
    .split(" ")
    .filter(Boolean),
);
const LAST = [
  "그거",
  "그것",
  "방금 거",
  "방금거",
  "마지막 거",
  "that one",
  "the last one",
  "the latest",
];
const ORDINALS: Record<string, number> = {
  첫: 1,
  두: 2,
  세: 3,
  네: 4,
  다섯: 5,
  first: 1,
  second: 2,
  third: 3,
  fourth: 4,
  fifth: 5,
};
const PARTICLE = /(을|를|은|는|이|가|도|만)$/u;

const clean = (text: string) =>
  text
    .toLowerCase()
    .replace(/[.!?。！？,]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim();

/** "2-1", "2-1번", "task 2-1": a part of a request she split. */
function partIn(text: string): { n: number; part: number } | undefined {
  const m = /(?:^|[^\d])(\d+)\s*-\s*(\d+)(?![\d])/u.exec(text);
  return m?.[1] && m[2] ? { n: Number(m[1]), part: Number(m[2]) } : undefined;
}

function numberIn(text: string): number | undefined {
  const digits = /(\d+)\s*번/u.exec(text) ?? /(?:task|number|#)\s*(\d+)/u.exec(text);
  if (digits?.[1]) return Number(digits[1]);
  const ordinal =
    /(첫|두|세|네|다섯)\s*번\s*째/u.exec(text) ??
    /\b(first|second|third|fourth|fifth)\b/u.exec(text);
  return ordinal?.[1] ? ORDINALS[ordinal[1]] : undefined;
}

/** The task a line names and what it asks of it; null for any other line. */
export function taskIntent(line: string): TaskIntent | null {
  const text = clean(line);
  const words = text.split(" ").filter(Boolean);
  if (words.length === 0 || words.length > MAX_WORDS) return null;
  const status = STATUS.some((s) => text.includes(s));
  const stop = !status && (STOP_END.has(words.at(-1) ?? "") || STOP_START.has(words[0] ?? ""));
  if (!stop && !status) return null;
  const act: TaskAct = stop ? "stop" : "status";
  const part = partIn(text);
  if (part && part.n > 0 && part.part > 0) return { act, target: part };
  const n = numberIn(text);
  if (n !== undefined && n > 0) return { act, target: { n } };
  if (LAST.some((w) => text.includes(w))) return { act, target: { last: true } };
  const named = words
    .filter((w) => !STOP_END.has(w) && !STOP_START.has(w) && !FILLER.has(w))
    .filter((w) => !STATUS.some((s) => s.includes(w) || w.includes(s.split(" ")[0] ?? "")))
    .map((w) => w.replace(PARTICLE, ""))
    .filter((w) => w.length >= 2 && !FILLER.has(w));
  if (named.length === 0) return null;
  // "How is the weather?" is no task's: words name one only with a word that points at a task, or
  // a question only a task is asked.
  if (status && !POINTS.some((w) => words.includes(w)) && !PROGRESS.some((p) => text.includes(p)))
    return null;
  return { act, target: { words: named } };
}
