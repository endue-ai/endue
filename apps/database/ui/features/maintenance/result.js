// A maintenance form's run (panel.js draws it below the form): while it goes on, how long it has
// run, the phase and blocks from the server's progress views as a bar, and the lock it waits for
// and who holds it; when it ends, how it ended in a sentence (the server's words on a failure),
// the server's output (VERBOSE and notices, which come with the statement's answer, ADR 0334), and the
// statistics before and after, the rows that changed marked.

import { el } from "../../dom.js";
import { formatDuration } from "../../format.js";
import { t } from "../../strings/index.js";
import { compared } from "./model.js";

/** @typedef {import("./controller.js").MaintenanceState} MaintenanceState */

/** The run's progress in a sentence, and its bar's value and maximum when known. */
export function progressLine(/** @type {MaintenanceState} */ s, now = Date.now()) {
  const run = s.run;
  if (!run) return { text: "", value: null, max: null, wait: "" };
  const ms = run.progress?.ms ?? Math.max(0, now - run.started);
  const p = run.progress;
  const parts = [t("features.maintenance.result.runningFor", { time: formatDuration(ms) })];
  if (p?.command) parts.push(p.command);
  if (p?.phase) parts.push(p.phase);
  if (p?.total)
    parts.push(
      t("features.maintenance.result.ofBlocks", {
        done: p.done ?? 0,
        total: p.total,
        percent: Math.floor(((p.done ?? 0) * 100) / p.total),
      }),
    );
  if (p?.relation) parts.push(p.relation);
  if (!p)
    parts.push(
      t(
        run.reads
          ? "features.maintenance.result.notInTheProgressViewsYet"
          : "features.maintenance.result.starting",
      ),
    );
  const wait = p?.wait
    ? t(
        p.blockedBy.length
          ? "features.maintenance.result.waitingForALockHeldBy"
          : "features.maintenance.result.waitingForALock",
        { wait: p.wait, pids: p.blockedBy.join(", ") },
      )
    : "";
  return {
    text: `${parts.join(" · ")}.`,
    value: p?.total ? (p.done ?? 0) : null,
    max: p?.total ?? null,
    wait,
  };
}

/** How a run ended, in one sentence. */
function endedOf(/** @type {NonNullable<MaintenanceState["run"]>} */ run) {
  if (run.status === "done")
    return t("features.maintenance.result.doneIn", { value: String(formatDuration(run.ms)) });
  if (run.status === "cancelled")
    return t("features.maintenance.result.cancelledAfter", {
      value: String(formatDuration(run.ms)),
    });
  return t("features.maintenance.result.failedAfter", { value: String(formatDuration(run.ms)) });
}

/** The run's section: its progress while it goes on, else its end, output and statistics. */
export function runSection(/** @type {Document} */ doc, /** @type {MaintenanceState} */ s) {
  const run = /** @type {NonNullable<MaintenanceState["run"]>} */ (s.run);
  const section = el(doc, "section", {
    class: "maint-run",
    "data-part": "run",
    "aria-label": t("features.maintenance.result.run"),
  });
  if (run.status === "running") {
    const line = progressLine(s);
    const bar = /** @type {HTMLProgressElement} */ (
      el(doc, "progress", {
        class: "desk-progress maint-bar",
        "aria-label": t("features.maintenance.result.progress"),
      })
    );
    if (line.max !== null && line.value !== null) {
      bar.max = line.max;
      bar.value = line.value;
    }
    section.append(
      el(doc, "p", { role: "status", "data-part": "progress" }, line.text),
      bar,
      ...(line.wait ? [el(doc, "p", { class: "maint-wait", "data-part": "wait" }, line.wait)] : []),
      ...(run.note ? [el(doc, "p", { class: "maint-note" }, run.note)] : []),
    );
    return section;
  }
  section.append(
    run.status === "failed"
      ? el(
          doc,
          "div",
          { class: "desk-error", role: "alert", "data-part": "ended" },
          el(doc, "p", {}, `${endedOf(run)} ${run.error}`),
        )
      : el(
          doc,
          "p",
          { role: "status", "data-part": "ended" },
          run.status === "cancelled" ? `${endedOf(run)} ${run.error}` : endedOf(run),
        ),
  );
  if (run.note) section.append(el(doc, "p", { class: "maint-note" }, run.note));
  if (run.output.length)
    section.append(
      el(
        doc,
        "details",
        { class: "maint-output", "data-part": "output", open: true },
        el(
          doc,
          "summary",
          {},
          t("features.maintenance.result.theServerSOutput", { count: run.output.length }),
        ),
        el(doc, "pre", {}, run.output.join("\n")),
      ),
    );
  if (run.before && run.after) {
    const rows = compared(s.target, run.before, run.after);
    section.append(
      el(
        doc,
        "table",
        { class: "desk-table maint-stats", "data-part": "stats" },
        el(doc, "caption", {}, t("features.maintenance.result.statisticsBeforeAndAfter")),
        el(
          doc,
          "thead",
          {},
          el(
            doc,
            "tr",
            {},
            ...[
              "",
              t("features.plans.comparePanel.before"),
              t("features.plans.comparePanel.after"),
            ].map((h) => el(doc, "th", { scope: "col" }, h)),
          ),
        ),
        el(
          doc,
          "tbody",
          {},
          ...rows.map((r) =>
            el(
              doc,
              "tr",
              r.changed ? { "data-changed": "true" } : {},
              el(doc, "th", { scope: "row" }, r.label),
              el(doc, "td", {}, r.before),
              el(doc, "td", {}, r.after),
            ),
          ),
        ),
      ),
    );
  }
  return section;
}
