/**
 * A line that says it comes after one of her running tasks (ADR 0779): "1번 끝나면 요약해서 보내
 * 줘", "두 번째 거 끝나고 메일 써 줘", "그거 하고 나서 정리해 줘", "끝나면 알려 줘", "when task 2
 * is done, send it", "then send it to me". It names the task by its number or as the newest; the
 * line then goes into that task's line of work, after what is in it (`task-lines.ts`). Read without
 * a model, in Korean and English for now, from the line's start only, and only when more words
 * follow: a line it cannot read goes on as before, and Eris may still follow a task herself
 * (`desk.eris.after`).
 */

export type FollowTarget = { n: number } | { last: true };

const ORDINALS: Record<string, number> = { 첫: 1, 두: 2, 세: 3, 네: 4, 다섯: 5 };

/** "끝나면", "끝나고", "끝난 뒤에", "다 하면", "하고 나서", "마치면", "다음에", "이후에". */
const KO_AFTER =
  "(?:끝나면|끝나고(?:\\s*나서)?|끝내고(?:\\s*나서)?|끝난\\s*(?:뒤|다음|후)에?|다\\s*(?:하면|되면|하고(?:\\s*나서)?|끝나면)|하고\\s*나서|마치면|마치고|이후에?|다음에)";
const KO_PARTICLE = "(?:이|가|은|는|을|를)?";

const PATTERNS: readonly [RegExp, (m: RegExpExecArray) => FollowTarget | undefined][] = [
  [
    new RegExp(`^(\\d+)\\s*번(?:\\s*작업)?\\s*${KO_PARTICLE}\\s*${KO_AFTER}\\s+`, "u"),
    (m) => ({ n: Number(m[1]) }),
  ],
  [
    new RegExp(
      `^(첫|두|세|네|다섯)\\s*번\\s*째(?:\\s*(?:거|것|작업|일))?\\s*${KO_PARTICLE}\\s*${KO_AFTER}\\s+`,
      "u",
    ),
    (m) => {
      const n = ORDINALS[m[1] ?? ""];
      return n ? { n } : undefined;
    },
  ],
  [
    new RegExp(
      `^(?:그거|그것|이거|이것|그\\s*작업|그\\s*일|방금\\s*거)\\s*${KO_PARTICLE}\\s*(?:${KO_AFTER}|하고)\\s+`,
      "u",
    ),
    () => ({ last: true }),
  ],
  [
    /^(?:끝나면|다\s*하면|다\s*되면|끝나고\s*나서|그\s*다음에|그러고\s*나서|그리고\s*나서|이어서)\s+/u,
    () => ({ last: true }),
  ],
  [
    /^(?:when|after|once)\s+(?:task\s*)?#?(\d+)\s+(?:is\s+)?(?:done|finished|finishes|ends|over)[,\s]+/iu,
    (m) => ({ n: Number(m[1]) }),
  ],
  [/^after\s+task\s*#?(\d+)[,\s]+/iu, (m) => ({ n: Number(m[1]) })],
  [
    /^(?:when|after|once)\s+(?:that|it|this)(?:\s+one)?\s+(?:is\s+)?(?:done|finished|finishes|ends|over)[,\s]+/iu,
    () => ({ last: true }),
  ],
  [/^(?:then|after that|and then)[,\s]+/iu, () => ({ last: true })],
];

/** The running task a line says it comes after; null for any other line. */
export function followOf(line: string): FollowTarget | null {
  const text = line.replace(/\s+/g, " ").trim();
  for (const [pattern, target] of PATTERNS) {
    const m = pattern.exec(text);
    if (!m) continue;
    // Something to do must follow: "끝나면?" alone asks, it does not follow.
    if (
      !text
        .slice(m[0].length)
        .replace(/[.!?。！？,]/gu, "")
        .trim()
    )
      return null;
    const found = target(m);
    if (found && (!("n" in found) || found.n > 0)) return found;
    return null;
  }
  return null;
}
