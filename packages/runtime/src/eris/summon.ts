import type { ShellCtx } from "../shell/context";
import { erisText } from "./copy";
import type { Hold } from "./push";
import { waitingFor, waitingLine, waitingNow } from "./waiting";

export const SUMMON = "desk.eris.summon";

/**
 * Open Eris's talk line when the shell summons her; with `hold`, her shortcut held down listens
 * until it is let go (`hold: "down"`, then `hold: "up"`, push.ts). What waits on the person she
 * lists first (ADR 0502); a failed run, once listed, has been seen.
 */
export function defineSummon(ctx: ShellCtx, hold?: Hold): () => void {
  const { commands } = ctx.runtime;
  return (
    commands?.define(SUMMON, {
      title: () => erisText(ctx.store.get().lang, "talk.summon"),
      owner: "desk",
      keywords: ["eris", "talk", "summon", "option enter", "에리스", "말하기"],
      run: (args) => {
        const held = (args as { hold?: unknown } | undefined)?.hold;
        if (hold && (held === "down" || held === "up")) {
          hold[held]();
          return;
        }
        const toggle = (args as { toggle?: unknown } | undefined)?.toggle === true;
        if (toggle && ctx.store.get().composer.open) {
          ctx.store.set({ composer: { open: false, text: "", selected: 0 } });
          return;
        }
        const waits = waitingNow(ctx.store);
        if (waits.length > 0) {
          ctx.eris.say(waitingLine(ctx.store.get().lang, waits));
          waitingFor(ctx.store).seen();
        }
        return commands.run("desk.shell.talk");
      },
    }) ?? (() => {})
  );
}
