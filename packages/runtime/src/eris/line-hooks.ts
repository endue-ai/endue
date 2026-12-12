/**
 * The one place a line the person typed or said stops before it reaches Eris as a new line (ADR
 * 0621, ADR 0625, ADR 0622): the answer to her waiting question first, then to her waiting offer,
 * then a protocol's phrase, a teaching, or "<routine name> 실행". Her reply, or undefined at once.
 */
import type { Store } from "../shell/state";
import { answerAsk } from "./ask-mount";
import { answerOffer } from "./offer";
import { takeProtocol } from "./protocol-run";

export function takeLine(
  ctx: { store: Store; wall(): number },
  line: string,
  how: { spoken?: boolean } = {},
): Promise<string> | undefined {
  return answerAsk(ctx, line, how) ?? answerOffer(ctx, line) ?? takeProtocol(ctx, line);
}
