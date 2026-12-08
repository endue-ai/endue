// The question Measure asks before a run that has something against it. Nothing has started while it
// is open; Escape, a click outside it and a run that is stopped all answer no.
import { h } from "../dom.js";

let next = 0;

/**
 * @param {{ title: string, reasons: string[], yes: string, no: string }} words
 * @param {AbortSignal} signal
 * @returns {Promise<boolean>}
 */
export function confirm({ title, reasons, yes, no }, signal) {
  return new Promise((resolve) => {
    if (signal.aborted) return resolve(false);
    const id = `lm-confirm-${++next}`;
    const before = document.activeElement;
    const open = new AbortController();
    const end = (/** @type {boolean} */ answer) => {
      open.abort();
      scrim.remove();
      if (before instanceof HTMLElement && before.isConnected) before.focus();
      resolve(answer);
    };
    const cancel = h("button.desk-btn", { type: "button", onClick: () => end(false) }, no);
    const go = h(
      "button.desk-btn.desk-btn-primary",
      { type: "button", onClick: () => end(true) },
      yes,
    );
    const dialog = h(
      "div.desk-dialog.lm-confirm",
      {
        role: "dialog",
        "aria-modal": "true",
        "aria-labelledby": id,
        "aria-describedby": `${id}-why`,
      },
      h("h2.lm-confirm-title", { id }, title),
      h(
        "div.lm-confirm-why",
        { id: `${id}-why` },
        reasons.map((reason) => h("p", null, reason)),
      ),
      h("div.lm-confirm-actions", null, cancel, go),
    );
    const scrim = h(
      "div.desk-scrim.lm-confirm-scrim",
      { onClick: (/** @type {Event} */ e) => e.target === scrim && end(false) },
      dialog,
    );
    document.addEventListener(
      "keydown",
      (event) => {
        // Nothing behind it hears a key.
        event.stopPropagation();
        if (event.key === "Escape") {
          event.preventDefault();
          end(false);
        } else if (event.key === "Tab") {
          event.preventDefault();
          (document.activeElement === cancel ? go : cancel).focus();
        }
      },
      { capture: true, signal: open.signal },
    );
    signal.addEventListener("abort", () => end(false), { signal: open.signal });
    document.body.append(scrim);
    cancel.focus();
  });
}
