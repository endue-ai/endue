// Eris's HUD over other apps through the shell (ADR 0604): what it shows goes as the shell's
// `eris_hud`, which only this page may use; what the person did on it (a choice picked, closed, the
// marks cleared, a line typed to her, Listening turned on or off, her question answered with a press,
// ADR 0920) comes back as the shell's event. So does a press on her that opened the desk (ADR 0832),
// with where she stood in this page when the shell knows it, and that the person begins to type
// (ADR 0982). An act the shell sends and this drops is a press that does nothing: the test holds the
// two to the same acts.
import type { HudAct, HudHost } from "@endue-ai/runtime";
import { invoke, listen } from "./host";

/** What the shell sends when the person picked a choice on the HUD, closed it, cleared the marks,
 * began to type her a line, typed it, turned Listening on or off, answered her question or pressed
 * her to open the desk. */
export const HUD_EVENT = "eris://hud";

/** The person's act, if `payload` is one. */
function actOf(payload: unknown): HudAct | null {
  const act = payload as {
    act?: unknown;
    n?: unknown;
    text?: unknown;
    id?: unknown;
    yes?: unknown;
    from?: { x?: unknown; y?: unknown };
  } | null;
  if (act?.act === "close") return { act: "close" };
  if (act?.act === "unmark") return { act: "unmark" };
  if (act?.act === "listen") return { act: "listen" };
  if (act?.act === "type") return { act: "type" };
  if (act?.act === "say" && typeof act.text === "string" && act.text.trim())
    return { act: "say", text: act.text };
  if (act?.act === "answer" && typeof act.id === "string" && act.id && typeof act.yes === "boolean")
    return { act: "answer", id: act.id, yes: act.yes };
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
