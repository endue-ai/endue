/**
 * What Eris's figure counts and answers about how she does (ADR 0665): a line about her day or a
 * missed call (`answer.ts`), and a hands-free command's mark as a request's end.
 */
import type { HandsFreeHeard } from "../eris/talk-types";
import { countMetric, type MetricsCtx } from "./count";

export { answerAboutHerself } from "./answer";

/** A hands-free command that ran, or could not, is a request too. */
export function countMark(ctx: MetricsCtx, mark: NonNullable<HandsFreeHeard["mark"]>): void {
  if (mark === "done") countMetric(ctx, "request.done");
  else if (mark === "problem") countMetric(ctx, "request.failed");
}
