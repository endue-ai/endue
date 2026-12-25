// The tooltip every number has: where it comes from and when, shown on hover and on keyboard focus,
// and named as the number's description for a screen reader.

/** @param {Document} doc @param {HTMLElement} tip the page's one tooltip */
export function mountTip(doc, tip) {
  /** @type {Element | undefined} */
  let on;
  const show = (/** @type {Element} */ target) => {
    const text = target.getAttribute("data-tip");
    if (!text) return;
    on = target;
    tip.textContent = text;
    tip.hidden = false;
    target.setAttribute("aria-describedby", tip.id);
    const box = target.getBoundingClientRect();
    tip.style.left = `${Math.max(0, box.left)}px`;
    tip.style.top = `${box.bottom + 4}px`;
  };
  const hide = () => {
    on?.removeAttribute("aria-describedby");
    on = undefined;
    tip.hidden = true;
  };
  const near = (/** @type {Event} */ event) =>
    event.target instanceof Element ? event.target.closest("[data-tip]") : null;
  const enter = (/** @type {Event} */ event) => {
    const found = near(event);
    if (found) show(found);
  };
  const leave = (/** @type {Event} */ event) => {
    if (near(event) === on) hide();
  };
  const keys = (/** @type {KeyboardEvent} */ event) => {
    if (event.key === "Escape" && on) hide();
  };
  doc.addEventListener("focusin", enter);
  doc.addEventListener("focusout", leave);
  doc.addEventListener("mouseover", enter);
  doc.addEventListener("mouseout", leave);
  doc.addEventListener("keydown", keys);
  return {
    hide,
    close() {
      for (const [name, fn] of /** @type {const} */ ([
        ["focusin", enter],
        ["focusout", leave],
        ["mouseover", enter],
        ["mouseout", leave],
      ]))
        doc.removeEventListener(name, fn);
      doc.removeEventListener("keydown", keys);
    },
  };
}
