/**
 * What Eris's figure counts and answers about how she does (ADR 0666): a line about Eris herself
 * (her day, a missed call, what she keeps: `keeps/answer.ts`), and a hands-free command's mark as
 * a request's end.
 */
import type { HandsFreeHeard, TalkDeps } from "../eris/talk-types";
import { answerOnHerOwn } from "../keeps/answer";
import { countMetric, type MetricsCtx } from "./count";

export { answerAboutHerself } from "./answer";

type Ctx = Parameters<typeof answerOnHerOwn>[0];

/** A hands-free command that ran, or could not, is a request too. */
export function countMark(ctx: MetricsCtx, mark: NonNullable<HandsFreeHeard["mark"]>): void {
  if (mark === "done") countMetric(ctx, "request.done");
  else if (mark === "problem") countMetric(ctx, "request.failed");
}

/**
 * Her spoken turn's deps with the counts around them: "오늘 어땠어?", a missed call or "나에 대해
 * 뭘 알아?" is answered on the desk before the line goes on, and a hands-free command's mark is a
 * request's end.
 */
export function countTalk(ctx: Ctx, deps: TalkDeps): TalkDeps {
  return {
    ...deps,
    // The answer so far and the line's voice go on: her reply is spoken as it streams (ADR 0611)
    // and a spoken number is checked against the person's voice (ADR 0613).
    answer: (heard, soFar, voice, ...clock) => {
      const own = answerOnHerOwn(ctx, heard);
      return own ? own.then((text) => ({ text })) : deps.answer(heard, soFar, voice, ...clock);
    },
    shown: (line, mark) => {
      countMark(ctx, mark);
      deps.shown?.(line, mark);
    },
  };
}
