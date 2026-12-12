/**
 * A line the person typed or said, answered on the desk before it goes on to Eris (ADR 0621,
 * ADR 0625, ADR 0650): first as the answer to what she asked, then as the yes, no or later to what
 * she offered, then as a line about her promises ("5분 타이머", "얼마 남았어?", "10분 미뤄").
 * Undefined, at once, when it is none of these: the line goes on to her as before.
 */
import { answerAsk } from "../eris/ask-mount";
import { answerOffer } from "../eris/offer";
import type { Store } from "../shell/state";
import { hubFor } from "./hub";

export function answerHere(
  ctx: { store: Store; wall(): number },
  line: string,
): Promise<string> | undefined {
  return answerAsk(ctx, line) ?? answerOffer(ctx, line) ?? hubFor(ctx.store).keeper?.answer(line);
}
