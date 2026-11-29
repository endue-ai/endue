// One tooltip for every reading: on hover and on focus, beside the value and inside the page. The
// pointer can move onto it, and Escape or a scroll puts it away.
import { h } from "../dom.js";

const GAP = 8;

export function createTip() {
  const el = h("div.desk-tooltip.lm-live-tip", { role: "tooltip", hidden: true });
  /** @type {{ target: HTMLElement, text: () => string } | undefined} */
  let shown;
  const open = new AbortController();

  function draw() {
    if (!shown) return;
    el.textContent = shown.text();
    const at = shown.target.getBoundingClientRect();
    const { width, height } = el.getBoundingClientRect();
    const right = document.documentElement.clientWidth - width - GAP;
    // Over the value, or under it when there is no room. It touches it, so a pointer can cross.
    const top = at.top - height >= 0 ? at.top - height : at.bottom;
    el.style.setProperty("left", `${Math.max(GAP, Math.min(at.left, right))}px`);
    el.style.setProperty("top", `${top}px`);
  }

  function hide() {
    shown = undefined;
    el.hidden = true;
  }

  /** The pointer left the value or the tooltip: kept while on the other, or while the value has the focus. @param {Event} event */
  function leave(event) {
    const to = /** @type {MouseEvent} */ (event).relatedTarget;
    const { target } = shown ?? {};
    if (!target || (to !== null && (to === el || to === target))) return;
    if (document.activeElement !== target) hide();
  }

  el.addEventListener("mouseleave", leave);
  const { signal } = open;
  document.addEventListener("keydown", (event) => event.key === "Escape" && hide(), { signal });
  document.addEventListener("scroll", hide, { capture: true, signal });

  return {
    /** Show `text` for a value on hover and focus. @param {HTMLElement} target @param {() => string} text */
    attach(target, text) {
      const show = () => {
        shown = { target, text };
        if (!el.isConnected) document.body.append(el);
        el.hidden = false;
        draw();
      };
      target.addEventListener("mouseenter", show);
      target.addEventListener("focus", show);
      target.addEventListener("mouseleave", leave);
      target.addEventListener("blur", hide);
    },
    /** Say what the readings are now. A value taken off the page takes its tooltip with it. */
    refresh() {
      if (shown && !shown.target.isConnected) hide();
      else draw();
    },
    close() {
      open.abort();
      hide();
      el.remove();
    },
  };
}
