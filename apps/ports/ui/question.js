// What Ports asks over its page, in the kit's dialog: the stop review and the sweep. They go on while
// they are open, so each is drawn again in place: a long list stays where the person scrolled it.
import { h } from "./dom.js";

/**
 * @param {Document} doc
 * @param {string} id  the page's `<dialog>`
 * @param {() => void} leave  what Escape does
 */
export function mountQuestion(doc, id, leave) {
  const dialog = /** @type {HTMLDialogElement} */ (doc.querySelector(`#${id}`));
  const title = h(doc, "h2", { class: "desk-dialog-title", id: `${id}-title` });
  const head = h(doc, "div", { class: "desk-dialog-head" }, title);
  const body = h(doc, "div", { class: "desk-dialog-body" });
  const foot = h(doc, "div", { class: "desk-dialog-foot" });
  dialog.append(head, body, foot);
  dialog.addEventListener("cancel", (event) => {
    event.preventDefault();
    leave();
  });
  return {
    dialog,
    foot,
    /**
     * Draw it, and open it when it is not.
     * @param {{ title: string, busy?: boolean, body: Node[], actions: Node[] }} now
     */
    draw(now) {
      title.textContent = now.title;
      head.replaceChildren(
        title,
        ...(now.busy ? [h(doc, "span", { class: "desk-spinner", "aria-hidden": "true" })] : []),
      );
      body.replaceChildren(...now.body);
      foot.replaceChildren(...now.actions);
      if (dialog.open) return;
      if (typeof dialog.showModal === "function") dialog.showModal();
      else dialog.setAttribute("open", "");
    },
    close() {
      if (dialog.open) dialog.close?.();
      dialog.removeAttribute("open");
    },
  };
}
