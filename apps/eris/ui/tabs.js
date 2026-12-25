// The Eris page's two views: Now (her pose, the conversation she goes on in and the typed line) and
// Conversations (every conversation the core keeps, ADR 0575). A tab list as the kit draws it: the
// arrow keys, Home and End move between the tabs, and the chosen one's panel shows.

const NAMES = ["now", "conversations"];

/**
 * @param {Document} doc
 * @param {(name: string) => void} shown hears each view the person or the desk shows
 */
export function mountTabs(doc, shown) {
  const tab = (/** @type {string} */ name) =>
    /** @type {HTMLButtonElement} */ (doc.getElementById(`tab-${name}`));
  const panel = (/** @type {string} */ name) =>
    /** @type {HTMLElement} */ (doc.getElementById(name === "now" ? "root" : name));
  let current = "now";
  const show = (/** @type {string} */ name, focus = false) => {
    if (!NAMES.includes(name)) return;
    current = name;
    for (const other of NAMES) {
      const chosen = other === name;
      tab(other).setAttribute("aria-selected", String(chosen));
      tab(other).tabIndex = chosen ? 0 : -1;
      panel(other).hidden = !chosen;
    }
    if (focus) tab(name).focus();
    shown(name);
  };
  for (const name of NAMES) {
    tab(name).addEventListener("click", () => show(name));
    tab(name).addEventListener("keydown", (event) => {
      const at = NAMES.indexOf(name);
      const to = {
        ArrowRight: NAMES[(at + 1) % NAMES.length],
        ArrowLeft: NAMES[(at + NAMES.length - 1) % NAMES.length],
        Home: NAMES[0],
        End: NAMES[NAMES.length - 1],
      }[event.key];
      if (!to) return;
      event.preventDefault();
      show(to, true);
    });
  }
  return {
    show,
    shown: () => current,
  };
}
