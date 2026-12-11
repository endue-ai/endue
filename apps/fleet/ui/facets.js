// What a run holds, in its detail (ADR 0544): each facet of the board's view with what it kept for
// the run as rows (a process and its port, a destination, a changed file), each row with the
// facet's actions, and one line naming the sources that are off. The board's loader asks the
// sources; this draws what it found for the run shown.

/**
 * @typedef {import("@endue-ai/bridge").UniversalEntry} Entry
 * @typedef {import("@endue-ai/bridge").UniversalFacet} Facet
 * @typedef {import("@endue-ai/bridge").UniversalAction} Action
 * @typedef {import("@endue-ai/app-sdk").FacetState} FacetState
 * @typedef {(id: string, params?: Record<string, string | number>) => string} Say
 * @typedef {{ t: Say, act(action: Action, item: unknown): void,
 *   list(words: string[]): string }} Hooks
 */

/** The app a facet's command belongs to: its id without the last part. @param {string} command */
export const providerOf = (command) => command.split(".").slice(0, -1).join(".");

/**
 * The facets' rows for `run`, and the line for the sources that are off; null when there is
 * neither.
 * @param {Document} doc
 * @param {readonly Facet[]} facets
 * @param {FacetState | null} state
 * @param {Entry} run
 * @param {Hooks} hooks
 */
export function drawFacets(doc, facets, state, run, { t, act, list }) {
  const make = (/** @type {string} */ tag, /** @type {string} */ className, text = "") => {
    const node = doc.createElement(tag);
    node.className = className;
    if (text) node.textContent = text;
    return node;
  };
  const box = make("div", "detail-facets");
  const found = new Map((state?.values.get(String(run.id)) ?? []).map((one) => [one.id, one]));
  for (const facet of facets) {
    const one = found.get(facet.id);
    if (!one || one.items.length === 0) continue;
    const section = make("section", "detail-facet");
    section.dataset.facet = facet.id;
    const title = facet.titleMessage ? t(facet.titleMessage) : facet.title;
    const rows = make("ul", "detail-facet-rows");
    for (const { title: name, detail, item } of one.items) {
      const row = make("li", "detail-facet-row");
      row.append(make("span", "detail-facet-name", name || title));
      if (detail) row.append(make("span", "detail-facet-more", detail));
      for (const action of facet.actions ?? []) {
        const words = action.titleMessage ? t(action.titleMessage) : (action.title ?? "");
        const button = make("button", "desk-btn desk-btn-quiet detail-facet-act", words);
        button.setAttribute("type", "button");
        button.dataset.command = action.command;
        button.addEventListener("click", () => act(action, item));
        row.append(button);
      }
      rows.append(row);
    }
    section.append(make("h3", "detail-facet-title", title), rows);
    box.append(section);
  }
  // Each source that is off, named once however many of its facets it takes away.
  const off = new Set(state?.off ?? []);
  const names = [
    ...new Set(
      facets.filter((f) => off.has(f.id)).map((f) => t(`source.${providerOf(f.command)}`)),
    ),
  ];
  if (names.length > 0)
    box.append(make("p", "detail-facet-off", t("facets.off", { sources: list(names) })));
  return box.childNodes.length > 0 ? box : null;
}
