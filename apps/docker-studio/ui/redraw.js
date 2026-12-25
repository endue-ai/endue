// A window drawn again in another language keeps what the person did in it: what they typed and
// chose in its fields, how far each part is scrolled, and where the focus was. Elements are found
// by their place in the tree, so a window that came out differently keeps nothing.

const FIELDS = "input, textarea, select";
const everyone = (/** @type {HTMLElement} */ root) => [...root.querySelectorAll("*")];

/** @param {HTMLElement} root */
export function keep(root) {
  const all = everyone(root);
  return {
    size: all.length,
    fields: all.flatMap((el, index) =>
      el.matches(FIELDS)
        ? [
            {
              index,
              value: /** @type {HTMLInputElement} */ (el).value,
              checked: /** @type {HTMLInputElement} */ (el).checked,
            },
          ]
        : [],
    ),
    scrolls: all.flatMap((el, index) =>
      el.scrollTop || el.scrollLeft ? [{ index, top: el.scrollTop, left: el.scrollLeft }] : [],
    ),
    focus: all.indexOf(/** @type {Element} */ (root.ownerDocument.activeElement)),
  };
}

/**
 * @param {HTMLElement} root the same window, drawn again
 * @param {ReturnType<typeof keep>} kept
 */
export function restore(root, kept) {
  const all = everyone(root);
  if (all.length !== kept.size) return;
  for (const { index, value, checked } of kept.fields) {
    const field = /** @type {HTMLInputElement} */ (all[index]);
    field.value = value;
    field.checked = checked;
  }
  for (const { index, top, left } of kept.scrolls) {
    const el = /** @type {Element} */ (all[index]);
    el.scrollTop = top;
    el.scrollLeft = left;
  }
  if (kept.focus >= 0) /** @type {HTMLElement} */ (all[kept.focus]).focus?.();
}
