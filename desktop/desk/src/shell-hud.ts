// Eris's HUD over other apps through the shell (ADR 0604): what it shows and putting it back at
// the top go as the shell's `eris_hud`, which only this page may use; what the person did on it
// (a choice picked, closed, the marks cleared) comes back as the shell's event. So does a press on
// her that opened the desk (ADR 0832), with where she stood in this page when the shell knows it.
import type { HudAct, HudHost } from "@endue-ai/runtime";
import { invoke, listen } from "./host";

/** What the shell sends when the person picked a choice on the HUD, closed it, cleared the marks
 * or pressed her to open the desk. */
export const HUD_EVENT = "eris://hud";

/** The person's act, if `payload` is one. */
function actOf(payload: unknown): HudAct | null {
  const act = payload as { act?: unknown; n?: unknown; from?: { x?: unknown; y?: unknown } } | null;
  if (act?.act === "close") return { act: "close" };
  if (act?.act === "unmark") return { act: "unmark" };
  if (act?.act === "open") {
    const { x, y } = act.from ?? {};
    const placed = typeof x === "number" && typeof y === "number";
    return placed && Number.isFinite(x) && Number.isFinite(y)
      ? { act: "open", from: { x, y } }
      : { act: "open" };
  }
  if (act?.act === "pick" && Number.isInteger(act.n) && (act.n as number) > 0)
    return { act: "pick", n: act.n as number };
  return null;
}

export function hudHost(): HudHost {
  const send = (args: Record<string, unknown>) => void invoke("eris_hud", args).catch(() => {});
  return {
    show: (view) => send({ view }),
    reset: () => send({ reset: true }),
    acts(listener) {
      let off: (() => void) | undefined;
      let gone = false;
      void listen(HUD_EVENT, ({ payload }) => {
        const act = actOf(payload);
        if (act && !gone) listener(act);
      }).then((stop) => {
        if (gone) stop();
        else off = stop;
      });
      return () => {
        gone = true;
        off?.();
      };
    },
  };
}
