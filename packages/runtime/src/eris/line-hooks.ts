/**
 * The one place a line the person typed stops before it reaches Eris as a new line (ADR 0621, ADR
 * 0625, ADR 0650, ADR 0622): the answer to her waiting question first, then to her waiting offer,
 * then a line about her promises (`answerHere`), then one about how she did (ADR 0666), then a
 * protocol's phrase, a teaching, or "<routine name> 실행". A spoken line goes the same way through `answerSpoken` (ask-mount.ts), whose answer
 * to her question counts only in its window (ADR 0623). Last, either way, "not now" or "why now?"
 * right after she spoke first (ADR 0632). Before all of them, a line that holds a key: it never
 * reaches a brain, and Settings › Brain opens (ADR 0712). A line the person wrote from away (`far`,
 * ADR 0960) answers nothing she asked, offered or said at the desk. Her reply, or undefined at once.
 */
import { answerTiming } from "../attention/timing";
import { answerAboutHerself } from "../metrics/answer";
import type { MetricsCtx } from "../metrics/count";
import { answerHere } from "../promise/answer";
import { hubFor } from "../promise/hub";
import type { ShellCtx } from "../shell/context";
import { answerSpoken } from "./ask-mount";
import { refuseKey } from "./brains";
import { takeProtocol } from "./protocol-run";

/** A protocol's line step runs as a typed line, past these hooks (`lines.ts`). */
export { useLines } from "./lines";

export function takeLine(
  ctx: MetricsCtx &
    Pick<ShellCtx, "store" | "attention"> & {
      runtime: { commands?: { run(command: string, args?: unknown): unknown } };
    },
  line: string,
  how: { spoken?: boolean; far?: boolean } = {},
): Promise<string> | undefined {
  const key = refuseKey(line, ctx.store.get().lang, (command, args) =>
    ctx.runtime.commands?.run(command, args),
  );
  if (key) return key;
  if (how.spoken) return answerSpoken(ctx, line) ?? answerTiming(ctx, line);
  return (
    (how.far ? hubFor(ctx.store).keeper?.answer(line) : answerHere(ctx, line)) ??
    answerAboutHerself(ctx, line) ??
    takeProtocol(ctx, line) ??
    (how.far ? undefined : answerTiming(ctx, line))
  );
}
