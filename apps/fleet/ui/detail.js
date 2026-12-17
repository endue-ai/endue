// A run's detail on the board, for a run Open cannot show elsewhere (one the person started outside
// the desk's terminals, or one of another source) and for desk.fleet.details: what it is, who runs
// it, where, its state and what it answered, then what it holds (ADR 0544); Back returns to the
// board.

/**
 * @typedef {import("@endue-ai/bridge").UniversalEntry} Entry
 * @typedef {(id: string, params?: Record<string, string | number>) => string} Say
 */

/**
 * @param {HTMLElement} box the panel, hidden until a run is shown
 * @param {Say} t
 * @param {{ back(): void, time(iso: string): string, holds(run: Entry): HTMLElement | null }} hooks
 *   `holds` draws what the run holds
 */
export function createDetail(box, t, hooks) {
  const doc = box.ownerDocument;
  /** @type {Entry | null} */
  let run = null;
  const text = (/** @type {string} */ tag, /** @type {string} */ className, value = "") => {
    const node = doc.createElement(tag);
    node.className = className;
    node.textContent = value;
    return node;
  };
  const draw = () => {
    if (!run) return box.replaceChildren();
    const back = text("button", "desk-btn desk-btn-quiet detail-back", t("detail.back"));
    back.setAttribute("type", "button");
    back.addEventListener("click", () => hooks.back());
    const rows = /** @type {Array<[string, unknown]>} */ ([
      ["detail.agent", run.agent],
      ["detail.state", run.status],
      ["detail.folder", run.cwd],
      ["detail.project", run.project],
      ["detail.branch", run.branch],
      ["detail.started", typeof run.start === "string" ? hooks.time(run.start) : ""],
      ["detail.ended", typeof run.end === "string" ? hooks.time(run.end) : ""],
      ["detail.result", run.result ?? run.question],
    ]).filter(([, value]) => typeof value === "string" && value !== "");
    const list = doc.createElement("dl");
    list.className = "detail-list";
    for (const [id, value] of rows)
      list.append(text("dt", "", t(id)), text("dd", "", String(value)));
    const holds = hooks.holds(run);
    // The detail opens with a page header: the run's title, and Back as its quiet action.
    const words = doc.createElement("div");
    words.className = "desk-header-text";
    words.append(text("h2", "desk-header-title detail-title", String(run.title ?? "")));
    const actions = doc.createElement("div");
    actions.className = "desk-header-actions";
    actions.append(back);
    const header = doc.createElement("header");
    header.className = "desk-header";
    header.append(words, actions);
    box.replaceChildren(header, list);
    if (holds) box.append(holds);
  };
  return {
    /** @param {Entry} shown */
    show(shown) {
      run = shown;
      draw();
      box.hidden = false;
      /** @type {HTMLElement | null} */ (box.querySelector(".detail-back"))?.focus();
    },
    hide() {
      run = null;
      box.hidden = true;
      box.replaceChildren();
    },
    get open() {
      return run !== null;
    },
    /** The run shown, or null. */
    get run() {
      return run;
    },
    /** The language, or what the run holds, changed. */
    label: draw,
  };
}
