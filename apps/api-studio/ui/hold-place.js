// What a redraw would lose.

/** What a redraw of `root` would lose: scroll positions, the typed text of fields, the focus and caret. Call the answer once the new tree is in. @param {HTMLElement} root */
export function holdPlace(root) {
  const all = () => [...root.querySelectorAll("*")];
  const key = (/** @type {Element} */ el) => `${el.tagName}.${el.className}`;
  const kept = all().map((el) => ({
    key: key(el),
    top: el.scrollTop,
    left: el.scrollLeft,
    text: el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement ? el.value : null,
  }));
  const focus = all().indexOf(/** @type {Element} */ (document.activeElement));
  const field = document.activeElement;
  const caret =
    field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement
      ? [field.selectionStart, field.selectionEnd, field.selectionDirection]
      : null;
  return () => {
    const now = all();
    now.forEach((el, i) => {
      const before = kept[i];
      if (!before || before.key !== key(el)) return;
      el.scrollTop = before.top;
      el.scrollLeft = before.left;
      if (
        before.text !== null &&
        (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) &&
        el.value !== before.text
      )
        el.value = before.text;
    });
    const back = now[focus];
    if (focus < 0 || !(back instanceof HTMLElement) || kept[focus]?.key !== key(back)) return;
    back.focus({ preventScroll: true });
    if (caret && (back instanceof HTMLInputElement || back instanceof HTMLTextAreaElement))
      back.setSelectionRange(caret[0] ?? null, caret[1] ?? null, caret[2] ?? undefined);
  };
}
