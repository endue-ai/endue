// One window for Eris alone (ADR 0900). The person picks it here from the windows on the screen; the
// core then holds every agent's looks and acts to it. The section says which window that is, or that
// it is closed, after which she reaches nothing until the person picks another or lifts it.

/**
 * @typedef {{ id: number, app: string, title?: string, desk?: boolean, layer: number,
 *   onScreen: boolean, bounds: { width: number, height: number } }} Window
 * @typedef {{ id: number, name: string }} Choice
 * @typedef {{ id: number, app: string, title?: string, open: boolean }} Kept
 * @typedef {import("./words.js").Say} Say
 */

/** A window less wide or high than this is none a person would pick: an app's helper. */
const LEAST = 40;

/** What a person calls a window: its title and its app, or its app alone. */
export const named = (
  /** @type {{ app: string, title?: string }} */ { app, title },
  /** @type {Say} */ t,
) => (title?.trim() ? t("only.named", { title: title.trim(), app }) : app);

/** The windows on the screen to pick from, front to back; names that are alike are numbered. */
export function choices(/** @type {Window[]} */ windows, /** @type {Say} */ t) {
  /** @type {Map<string, number>} */
  const seen = new Map();
  /** @type {Choice[]} */
  const all = [];
  for (const window of windows) {
    const { width, height } = window.bounds;
    if (window.layer !== 0 || !window.onScreen || window.desk) continue;
    if (width < LEAST || height < LEAST) continue;
    const name = named(window, t);
    const nth = (seen.get(name) ?? 0) + 1;
    seen.set(name, nth);
    all.push({ id: window.id, name: nth > 1 ? `${name} (${nth})` : name });
  }
  return all;
}

/**
 * The section's part of the page: `keepTo` hears the window picked, or none to lift it.
 * @param {Document} doc
 * @param {(window?: number) => void} keepTo
 * @param {Say} t
 */
export function createOnlyView(doc, keepTo, t) {
  const pick = (/** @type {string} */ id) => /** @type {HTMLElement} */ (doc.getElementById(id));
  const select = /** @type {HTMLSelectElement} */ (pick("only-window"));
  const choose = /** @type {HTMLButtonElement} */ (pick("only-choose"));
  const lift = pick("only-lift");
  pick("only-form").addEventListener("submit", (event) => {
    event.preventDefault();
    if (select.value) keepTo(Number(select.value));
  });
  lift.addEventListener("click", () => keepTo());
  /** The options drawn, so a select the person has open is not drawn again under their hand. */
  let drawn = "";

  return (
    /** @type {{ state: string, only: Kept | null, windows: Window[] }} */
    { state, only, windows },
  ) => {
    pick("only").hidden = state !== "ready";
    const text = only
      ? t(only.open ? "only.kept" : "only.closed", { window: named(only, t) })
      : t("only.every");
    pick("only-text").textContent = text;
    lift.hidden = !only;
    const listed = choices(windows, t);
    choose.disabled = listed.length === 0;
    select.disabled = listed.length === 0;
    const options = listed.length ? listed : [{ id: "", name: t("only.none") }];
    const next = JSON.stringify(options);
    if (next === drawn) return;
    drawn = next;
    const was = select.value || String(only?.id ?? "");
    select.replaceChildren(
      ...options.map(({ id, name }) => {
        const option = doc.createElement("option");
        option.value = String(id);
        option.textContent = name;
        option.selected = option.value === was;
        return option;
      }),
    );
  };
}
