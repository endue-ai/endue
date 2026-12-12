/**
 * The one place a line the person typed or said stops before it reaches Eris as a new line (ADR
 * 0621, ADR 0625, ADR 0650, ADR 0622): the answer to her waiting question first (a spoken one only
 * in its window, ADR 0623), then to her waiting offer, then a line about her promises, then a
 * protocol's phrase, a teaching, or "<routine name> 실행". Her reply, or undefined at once.
 */
import { answerHere } from "../promise/answer";
import type { Store } from "../shell/state";
import { answerSpoken } from "./ask-mount";
import { takeProtocol } from "./protocol-run";

/** A protocol's line step runs as a typed line, past these hooks (`lines.ts`). */
export { useLines } from "./lines";

export function takeLine(
  ctx: { store: Store; wall(): number },
  line: string,
  how: { spoken?: boolean } = {},
): Promise<string> | undefined {
  const answered = how.spoken ? answerSpoken(ctx, line) : answerHere(ctx, line);
  return answered ?? takeProtocol(ctx, line);
}
