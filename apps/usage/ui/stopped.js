// The runs a limit stopped (#864 marks them): each says so and when the limit resets, with a mark the
// person sets to be told when it has. Nothing here starts a run again.
import { el } from "./dom.js";
import { mark } from "./view.js";

/**
 * @typedef {import("./app.js").Run} Run
 * @typedef {import("./app.js").AccountLimits} AccountLimits
 */

/**
 * When the limit that stopped `run` resets: the run's own time, else the window it names in an
 * account of its program.
 * @param {Run} run
 * @param {AccountLimits[]} limits
 */
export function resetOf(run, limits) {
  const own = run.limit?.resetsAt;
  if (own) return Date.parse(own);
  const window = limits
    .filter((one) => one.agent === run.agent)
    .flatMap((one) => one.windows)
    .find((one) => one.id === run.limit?.window && one.resetsAt);
  return window?.resetsAt ? Date.parse(window.resetsAt) : undefined;
}

/**
 * @param {Document} doc
 * @param {{
 *   say: import("./words.js").Words,
 *   reminding: (runId: string) => boolean,
 *   mark: (run: Run, resetsAt: number | undefined) => void,
 * }} deps `mark` sets the reminder on a run, or takes it back when `resetsAt` is undefined
 */
export function createStopped(doc, { say, reminding, mark: toggle }) {
  const { t } = say;
  const box = /** @type {HTMLElement} */ (doc.getElementById("stopped"));
  const list = /** @type {HTMLElement} */ (box.querySelector("ul"));

  /** @param {Run} run @param {number | undefined} reset @param {number} now */
  function row(run, reset, now) {
    const over = reset !== undefined && reset <= now;
    const why =
      reset === undefined
        ? t("stopped.why")
        : over
          ? t("stopped.over")
          : t("stopped.until", { time: say.when(reset, now) });
    const item = el(
      doc,
      "li",
      { class: "desk-list-row stopped", "data-run": run.runId },
      el(
        doc,
        "span",
        { class: "desk-list-title" },
        mark(doc, say, run.agent),
        run.prompt || say.program(run.agent),
      ),
      el(doc, "span", { class: "desk-list-desc" }, why),
    );
    if (reset !== undefined && !over) {
      const on = reminding(run.runId);
      const button = el(
        doc,
        "button",
        { type: "button", class: "desk-btn", "data-act": "remind", "aria-pressed": String(on) },
        on ? t("stopped.reminding") : t("stopped.remind"),
      );
      button.addEventListener("click", () => toggle(run, on ? undefined : reset));
      item.append(button);
    }
    return item;
  }

  return {
    /** @param {Run[]} runs @param {AccountLimits[]} limits @param {number} now */
    draw(runs, limits, now) {
      const stopped = runs.filter((run) => run.state === "failed" && run.limit);
      box.hidden = stopped.length === 0;
      list.replaceChildren(...stopped.map((run) => row(run, resetOf(run, limits), now)));
    },
  };
}
