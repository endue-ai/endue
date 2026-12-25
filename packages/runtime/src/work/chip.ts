/**
 * The folder Eris works in, as a chip over the open talk line (ADR 0892), first of what goes with
 * the next line: its name, the branch and what she may do there. Its press opens the panel that
 * changes them (`panel.ts`). It shows once the person works with folders at all: one is given, or
 * was before, or the panel is open.
 */
import type { ShellCtx } from "../shell/context";
import { h } from "../shell/dom";
import { icon } from "../shell/icons";
import { workText } from "./copy";
import { workFor } from "./state";

/** The panel's id, and the store's popover while it is open. */
export const PANEL = "talk-work";

/** Mount the chip; `press` opens the panel or closes it. `draw` answers whether it shows. */
export function workChip(ctx: Pick<ShellCtx, "store">, press: () => void) {
  const work = workFor(ctx.store);
  const name = h("span", { class: "work-chip-name" });
  const more = h("span", { class: "work-chip-more" });
  const el = h(
    "button",
    {
      class: "desk-chip work-chip",
      type: "button",
      hidden: true,
      "aria-controls": PANEL,
      "data-key": "work-chip",
      onClick: (e: Event) => {
        e.stopPropagation();
        press();
      },
    },
    icon("folder", 12),
    name,
    more,
  );
  /** Draw it for a line to Eris that is open (`shown`), with the panel open or not. */
  const draw = (shown: boolean, open: boolean): boolean => {
    const { lang } = ctx.store.get();
    const { known, folder, recent } = work.now();
    const shows = shown && (open || (known && (folder !== null || recent.length > 0)));
    el.hidden = !shows;
    el.setAttribute("aria-expanded", String(open));
    name.textContent = folder?.name ?? workText(lang, "chip.none");
    const said = folder ? [folder.branch, workText(lang, `access.${folder.access}`)] : [];
    more.textContent = said.filter(Boolean).join(" · ");
    if (folder) {
      el.setAttribute(
        "aria-label",
        [workText(lang, "chip.label", { folder: folder.name }), ...said].filter(Boolean).join(", "),
      );
      el.title = folder.path;
    } else {
      el.removeAttribute("aria-label");
      el.removeAttribute("title");
    }
    return shows;
  };
  return { el, draw };
}
