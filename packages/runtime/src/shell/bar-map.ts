/**
 * The work map on the agent bar, first in it (ADR 0969): a control that opens the map of the
 * person's own work and every island of Eris's (`islands/MapPanel.ts`). It says no number: how the
 * work stands is her seat's to say (ADR 0841). The bar draws it while her work gathers in islands
 * (`desk.islands.on`). A press that cannot open the map, as while the screen is shared, says why in
 * a notice.
 */
import type { Language } from "@endue-ai/bridge";
import { runGesture } from "../gesture";
import { islandsText } from "../islands/copy";
import { MAP } from "../islands/MapPanel";
import { withTip } from "./bar-tip";
import type { ShellCtx } from "./context";
import { h } from "./dom";
import { icon } from "./icons";
import type { DeskState } from "./state";

/** The word under the control in a new desk's first week (`names.ts`). */
export const mapWord = (lang: Language): string => islandsText(lang, "mapTitle");

/** The control: the map's mark, named by its tooltip. */
export function mapControl(
  ctx: ShellCtx,
  s: Pick<DeskState, "lang" | "popover">,
): HTMLButtonElement {
  const label = islandsText(s.lang, "map");
  const button = h(
    "button",
    {
      class: "icon-button bar-map",
      type: "button",
      "data-key": "work-map",
      "aria-label": label,
      "aria-haspopup": "dialog",
      "aria-expanded": String(s.popover === "islands-map"),
      onClick: () => void runGesture(ctx.runtime, MAP),
    },
    icon("map", 18),
  );
  return withTip(button, () => [label]);
}
