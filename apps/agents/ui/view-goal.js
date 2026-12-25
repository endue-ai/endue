// "Start with a goal"'s DOM (ADR 0749), the web's goal panel: the goal field and Draft my agent;
// while a draft waits, how many are ahead and Cancel; while Eris drafts, her three steps and Stop;
// a failed draft's reason with Try again and Set up manually; and the drafted agent to review, with
// Approve and create agent and Undo. The field is the page's own, so typing survives every redraw.

import { errorPanel } from "@endue-ai/ui";
import { button, el, fill } from "./dom.js";
import { list as joined, language, t } from "./say.js";

/**
 * @typedef {import("./goal.js").GoalState} GoalState
 * @typedef {import("./studio-api.js").GoalDefinition} GoalDefinition
 * @typedef {object} GoalViewActions
 * @property {(goal: string) => void} type
 * @property {(retry?: boolean) => void} start
 * @property {() => void} cancel
 * @property {() => void} approve
 * @property {() => void} undo
 * @property {() => void} manual   Build from scratch instead
 */

/** The built-in tool groups endue.ai names, by their ids. */
const TOOLS = /** @type {Record<string, string>} */ ({
  artifact: "tool.artifact",
  routine: "tool.routine",
  memory: "tool.memory",
  project: "tool.project",
  skill_meta: "tool.skillMeta",
  visualize: "tool.visualize",
  connector_cards: "tool.connectorCards",
  web_fetch: "tool.webFetch",
  utility: "tool.utility",
  workspace: "tool.workspace",
  image: "tool.image",
});
const STEPS = ["goal.stepRead", "goal.stepPick", "goal.stepFill"];

/**
 * @param {Document} doc
 * @param {GoalViewActions} actions
 */
export function createGoalView(doc, actions) {
  const pick = (/** @type {string} */ id) => /** @type {HTMLElement} */ (doc.getElementById(id));
  const field = /** @type {HTMLTextAreaElement} */ (pick("goal-text"));
  const go = /** @type {HTMLButtonElement} */ (pick("goal-go"));
  const status = pick("goal-status");
  const review = pick("goal-review");
  field.addEventListener("input", () => {
    actions.type(field.value);
    go.disabled = !field.value.trim();
  });
  field.addEventListener("keydown", (event) => {
    if (event.key !== "Enter" || event.shiftKey || event.isComposing) return;
    event.preventDefault();
    if (!go.disabled) actions.start();
  });
  go.addEventListener("click", () => actions.start());

  const row = (/** @type {string} */ label, /** @type {string} */ value) =>
    el(
      doc,
      "div",
      { class: "goal-row" },
      el(doc, "dt", { text: label }),
      el(doc, "dd", { text: value }),
    );
  const listed = (/** @type {string[]} */ items) => (items.length ? joined(items) : t("goal.none"));

  const drawReview = (/** @type {GoalDefinition} */ d, /** @type {GoalState} */ s) => {
    const expired = d.status === "declined" || Date.parse(d.expiresAt ?? "") <= Date.now();
    const policy = d.autonomy
      ? t("goal.policy", { n: d.autonomy.maxChildren, m: d.autonomy.minimumIntervalMinutes })
      : t("goal.none");
    fill(
      review,
      el(doc, "h3", { text: t("goal.review") }),
      el(
        doc,
        "header",
        { class: "goal-who" },
        el(doc, "strong", { text: d.name }),
        d.description ? el(doc, "small", { class: "desk-muted", text: d.description }) : null,
      ),
      el(
        doc,
        "dl",
        { class: "goal-spec" },
        row(t("goal.role"), d.role),
        row(t("goal.instructions"), d.instructions),
        row(t("goal.tools"), listed(d.toolGroups.map((g) => (TOOLS[g] ? t(TOOLS[g]) : g)))),
        row(t("goal.skills"), listed(d.skills.map((k) => k.name))),
        row(t("goal.connectors"), listed(d.connections.map((c) => c.name || c.id))),
        row(t("goal.autonomy"), policy),
      ),
      el(doc, "p", { class: "desk-muted", text: t("goal.activation") }),
      expired ? errorPanel(doc, { text: t("goal.expired"), tone: "warning", icon: "clock" }) : null,
      s.error ? errorPanel(doc, { title: t("build.failed"), error: s.failure }) : null,
      el(
        doc,
        "div",
        { class: "inspector-actions" },
        button(
          doc,
          s.phase === "approving" ? t("goal.approving") : t("goal.approve"),
          () => actions.approve(),
          { variant: "primary", attrs: { disabled: s.phase === "approving" || expired } },
        ),
        button(doc, t("goal.undo"), () => actions.undo(), { variant: "quiet" }),
      ),
    );
  };

  /** How far the draft is: the stages behind `at` done, and the one it is at going on or `failed`. */
  const drawStages = (/** @type {number} */ at, failed = false) =>
    el(
      doc,
      "ol",
      { class: "desk-stages", "aria-label": t("goal.steps") },
      ...STEPS.map((id, i) => {
        const n = i + 1;
        const state = n < at ? " is-done" : n === at && failed ? " is-failed" : "";
        const sign = n < at ? "check" : n === at && failed ? "alert" : "";
        return el(
          doc,
          "li",
          {
            class: `desk-stage${state}`,
            "aria-current": n === at && !failed ? "step" : undefined,
          },
          el(
            doc,
            "span",
            { class: "desk-stage-mark", "aria-hidden": "true" },
            sign ? el(doc, "desk-icon", { name: sign, size: "14" }) : String(n),
          ),
          t(id),
        );
      }),
    );

  const drawStatus = (/** @type {GoalState} */ s) => {
    const job = s.job;
    if (s.phase === "queued" && job)
      return [
        el(doc, "strong", { text: t("goal.queued") }),
        job.ahead ? el(doc, "small", { text: t("goal.ahead", { n: job.ahead }) }) : null,
        button(doc, t("goal.cancel"), () => actions.cancel(), { variant: "quiet" }),
      ];
    if (s.phase === "working" || s.phase === "loading") {
      const at = s.phase === "loading" ? 3 : Math.min(Math.max(job?.step ?? 1, 1), 3);
      return [
        el(doc, "strong", { text: t("goal.working") }),
        drawStages(at),
        el(doc, "span", {
          class: "sr-only",
          text: t("goal.stepNow", { n: at, total: 3, label: t(STEPS[at - 1] ?? "") }),
        }),
        s.phase === "working"
          ? button(doc, t("goal.stop"), () => actions.cancel(), { variant: "quiet" })
          : null,
      ];
    }
    if (s.phase === "failed" && job) {
      const limit = job.error?.code === "limit";
      const when = job.error?.resetsAt
        ? new Date(job.error.resetsAt).toLocaleString(language())
        : "";
      const manual = button(doc, t("goal.manual"), () => actions.manual(), { variant: "quiet" });
      if (limit)
        return [
          errorPanel(doc, {
            title: t("goal.limit"),
            fix: when ? t("goal.resets", { when }) : "",
            tone: "warning",
            icon: "clock",
            actions: [manual],
          }),
        ];
      const again = button(doc, t("goal.retry"), () => actions.start(true), { variant: "primary" });
      return [
        // The stage it stopped at, where that is known.
        job.step ? drawStages(job.step, true) : null,
        errorPanel(doc, {
          title: t("goal.failed"),
          error: job.error?.code,
          actions: [again, manual],
        }),
      ];
    }
    if (s.refused)
      return [
        errorPanel(doc, {
          text: s.refused === "queue_full" ? t("goal.queueFull") : t("goal.rateLimited"),
          tone: "warning",
          icon: "clock",
          actions: [button(doc, t("goal.manual"), () => actions.manual(), { variant: "quiet" })],
        }),
      ];
    if (s.error && !s.draft)
      return [
        errorPanel(doc, {
          title: t("goal.failed"),
          error: s.failure,
          retry: () => actions.start(),
        }),
      ];
    return [];
  };

  return {
    /** @param {GoalState} s */
    show(s) {
      const reviewing = Boolean(s.draft);
      pick("goal-ask").hidden = reviewing;
      if (doc.activeElement !== field && field.value !== s.goal) field.value = s.goal;
      const busy = ["sending", "queued", "working", "loading"].includes(s.phase);
      field.disabled = busy;
      go.disabled = busy || !s.goal.trim();
      go.textContent = t("goal.propose");
      const parts = drawStatus(s);
      status.hidden = parts.length === 0;
      status.dataset.phase = s.phase;
      fill(status, ...parts);
      review.hidden = !reviewing;
      if (s.draft) drawReview(s.draft, s);
    },
  };
}
