/**
 * What a sweep handed Eris for the next line, as a chip over the talk line beside the agent's and
 * the attachments' (ADR 0296, ADR 0729): the windows it picked, or its snapshot with a small
 * picture. It goes with one line (Composer.ts); its close button leaves it out.
 */
import type { ShellCtx } from "./context";
import { h } from "./dom";
import { icon } from "./icons";

/** Mount the chip; `draw` answers whether there is something to show. */
export function talkContext(ctx: Pick<ShellCtx, "store" | "tr">) {
  const lead = h("span", { class: "talk-context-lead", "aria-hidden": "true" });
  const text = h("span", { class: "talk-context-text" });
  const clear = h(
    "button",
    {
      class: "icon-button talk-chip-clear",
      type: "button",
      onClick: (e: Event) => {
        e.stopPropagation();
        ctx.store.set((s) => ({ sweep: { ...s.sweep, context: null } }));
      },
    },
    icon("close", 12),
  );
  // Empty while nothing was handed over: a hidden button would still want a name.
  const el = h("span", { class: "desk-chip talk-context", hidden: true });
  let drawn = "";
  const draw = (): boolean => {
    const context = ctx.store.get().sweep.context;
    el.hidden = context === null;
    if (!context) {
      el.replaceChildren();
      drawn = "";
      return false;
    }
    clear.setAttribute("aria-label", ctx.tr("attachRemove", { x: context.label }));
    const key = `${context.label}\n${context.image ?? ""}`;
    if (key === drawn) return true;
    drawn = key;
    el.replaceChildren(lead, text, clear);
    text.textContent = context.label;
    el.title = context.label;
    lead.replaceChildren(
      context.image
        ? h("img", { class: "talk-context-thumb", src: context.image, alt: "" })
        : icon("floating", 14),
    );
    return true;
  };
  return { el, draw };
}
