/**
 * The model that hears when the person's line has ended (ADR 0880). The desk takes it on its own
 * (ADR 0882, `kept-model.ts`): at start, and again after a line that ended before it was here. It
 * runs in the core (`audio.turn.check`), which keeps nothing. Settings drives it through
 * `desk.eris.lineEnd`. While it is on and here, her line's end hears it (`turn-sight.ts`); otherwise
 * nothing is sent to the core and the word list decides alone.
 */
import type { ShellCtx } from "../shell/context";
import { erisText } from "./copy";
import { inUse, type KeptModelStatus, mountKeptModel } from "./kept-model";
import type { TurnHost } from "./turn-sight";

/** How likely a line is complete, heard on this computer (audio.turn.check). */
export interface LineEndEar {
  check(samples: Int16Array): Promise<number>;
}

/** The command Settings runs with `{ action }`, answered with the model's status after it. */
export const LINE_END_COMMAND = "desk.eris.lineEnd";

type Ctx = Pick<ShellCtx, "bridge" | "runtime" | "store">;

/**
 * Define `desk.eris.lineEnd` where the desk has the model's download and the core's check; `host` is
 * what her line's end asks while the model is in use.
 */
export function mountLineEndModel(ctx: Ctx): { host?: TurnHost; stop(): void } {
  const ear = ctx.bridge.audio?.lineEnd;
  const model = ctx.bridge.lineEndModel;
  if (!ear || !model) return { stop: () => {} };
  let on = false;
  /** The model's last status: in use there, it is here, whatever the core answers. */
  let last: KeptModelStatus | null = null;
  const { keep, stop } = mountKeptModel(ctx, {
    model,
    command: LINE_END_COMMAND,
    title: () => erisText(ctx.store.get().lang, "lineEnd.title"),
    keywords: ["eris", "voice", "turn", "line end", "에리스", "음성", "말 끝"],
    seen: (status) => {
      last = status;
      on = inUse(status);
    },
  });
  keep();
  const host: TurnHost = {
    async ended(samples) {
      if (!on) {
        // Not here yet, or turned off: the words decide this line, and the desk asks the shell to
        // take it again (a no holds there). A model that is here but the core cannot run waits
        // for Settings.
        if (!inUse(last)) keep();
        return undefined;
      }
      // Without the model after all (removed elsewhere, its file gone), ask nothing more until
      // Settings says it is back.
      return ear.check(samples).catch(() => {
        on = false;
        return undefined;
      });
    },
  };
  return { host, stop };
}
