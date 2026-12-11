// The parts list beside the view: every part in the scene's order, each a button. Focus lights the
// part in the view, a press or Enter opens its card, and its name is read out with its type and bytes.
import { h } from "../dom.js";
import { t } from "../say.js";
import { summaryOf } from "./card.js";

/** @typedef {import("./parts.js").Part} Part @typedef {import("./parts.js").Scene} Scene */

/**
 * @param {Scene} scene
 * @param {{ light: (part: Part | undefined) => void, open: (part: Part) => void }} on
 */
export function createList(scene, on) {
  /** @type {Map<string, HTMLElement>} */
  const buttons = new Map();
  const items = scene.parts.map((part) => {
    const button = h(
      "button.desk-row.lm-in-part",
      {
        type: "button",
        dataset: { part: part.id, kind: part.kind, stated: String(part.stated) },
        onFocus: () => on.light(part),
        onBlur: () => on.light(undefined),
        onClick: () => on.open(part),
        onKeydown: (/** @type {KeyboardEvent} */ e) => {
          if (e.key !== "Enter") return;
          // The click a button makes of Enter would open it a second time.
          e.preventDefault();
          on.open(part);
        },
      },
      h("span.lm-in-swatch", {
        dataset: { color: part.stated ? (part.color ?? "none") : "outline" },
        "aria-hidden": "true",
      }),
      h("span.lm-in-part-text", null, summaryOf(part)),
    );
    buttons.set(part.id, button);
    return h("li", null, button);
  });
  const el = h(
    "nav.lm-in-parts",
    { "aria-label": t("inside.parts") },
    h("ol.lm-in-part-list", null, items),
  );
  return {
    el,
    /** The button of a part. @param {string} id */
    button: (id) => buttons.get(id),
    /** Mark the part lit by the view. @param {string | undefined} id */
    mark(id) {
      for (const [key, b] of buttons) b.toggleAttribute("data-active", key === id);
    },
  };
}
