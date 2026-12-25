// The page's dialogs, in the kit's: a form with its title first and its buttons last stands over the
// page, the title and the hint under it at the head, the buttons at the foot, and what is between
// them scrolls. The forms are the page's own (index.html) and the features' (view-dialog.js).

/**
 * Put a form in a dialog of its own, in the place where it is.
 * @param {Document} doc
 * @param {HTMLElement} form
 * @param {() => void} leave what Escape does
 */
export function modal(doc, form, leave) {
  const part = (/** @type {string} */ tag, /** @type {string} */ name) => {
    const el = doc.createElement(tag);
    el.className = name;
    return el;
  };
  const dialog = /** @type {HTMLDialogElement} */ (part("dialog", "desk-dialog"));
  dialog.classList.toggle("is-wide", form.classList.contains("wide"));
  for (const name of ["aria-label", "aria-labelledby"]) {
    const value = form.getAttribute(name);
    if (value !== null) dialog.setAttribute(name, value);
    form.removeAttribute(name);
  }

  const head = part("div", "desk-dialog-head");
  const foot = part("div", "desk-dialog-foot");
  const body = part("div", "desk-dialog-body");
  const about = doc.createElement("div");
  const title = form.querySelector("h2");
  const hint = title?.nextElementSibling;
  title?.classList.add("desk-dialog-title");
  about.append(...[title, hint?.matches(".hint") ? hint : null].filter((node) => node != null));
  head.append(about);
  const buttons = form.querySelector(":scope > .buttons");
  foot.append(...(buttons?.children ?? []));
  buttons?.remove();
  body.append(...form.childNodes);
  form.append(head, body, ...(foot.childElementCount ? [foot] : []));
  form.hidden = false;
  if (form.isConnected) form.replaceWith(dialog);
  dialog.append(form);

  // A select's open list takes Escape for itself, and a page cannot ask whether it was open.
  const inList = (/** @type {EventTarget | null} */ at) =>
    /** @type {Element | null} */ (at)?.matches?.("select") ?? false;
  dialog.addEventListener("keydown", (event) => {
    if (event.key !== "Escape" || event.defaultPrevented || event.isComposing) return;
    if (inList(event.target)) return;
    event.preventDefault();
    leave();
  });
  dialog.addEventListener("cancel", (event) => {
    if (event.target !== dialog) return;
    event.preventDefault();
    if (!inList(doc.activeElement)) leave();
  });

  return {
    dialog,
    /** Whether it is on screen. */
    shown: () => dialog.hasAttribute("open"),
    show() {
      if (dialog.hasAttribute("open")) return;
      if (typeof dialog.showModal === "function") dialog.showModal();
      else dialog.setAttribute("open", "");
    },
    hide() {
      if (typeof dialog.close === "function") dialog.close();
      dialog.removeAttribute("open");
    },
  };
}
