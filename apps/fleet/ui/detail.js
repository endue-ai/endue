// A run's detail on the board, for a run Open cannot show elsewhere: one the person started outside
// the desk's terminals, or one of another source. What it is, who runs it, where, its state and
// what it answered; Back returns to the board.

/**
 * @typedef {import("@endue-ai/bridge").UniversalEntry} Entry
 * @typedef {(id: string, params?: Record<string, string | number>) => string} Say
 */

/**
 * @param {HTMLElement} box the panel, hidden until a run is shown
 * @param {Say} t
 * @param {{ back(): void, time(iso: string): string }} hooks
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
    box.replaceChildren(back, text("h2", "detail-title", String(run.title ?? "")), list);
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
    /** The language changed. */
    label: draw,
  };
}
