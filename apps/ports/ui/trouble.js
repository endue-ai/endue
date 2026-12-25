// What did not go through, as the kit's panel says it: a look that has nothing to show, an install the
// person asked for, and a stop that did not reach its process.
import { caught, errorPanel } from "@endue-ai/ui";
import { h } from "./dom.js";

/**
 * Why there is nothing to show: `error` is the system's own, `log` what the program wrote.
 * @typedef {{ kind: "refused" | "missing" | "failed" | "unsupported", program: string,
 *   error?: unknown, log?: string }} Problem
 * @typedef {import("@endue-ai/ui").ErrorPanel} ErrorPanel
 * @typedef {{ t(id: string, params?: Record<string, string | number>): string }} Say
 */

/** Why, and what to do, in the app's own words. */
const wordsOf = (/** @type {Problem} */ { kind, program }, /** @type {Say} */ { t }) => ({
  cause: t(`problem.${kind}`, { program }),
  fix: t(`problemDo.${kind}`),
});

/** What went wrong, in sentences, for whom a command answers. @param {Problem | null} problem @param {Say} say */
export function problemText(problem, say) {
  const { cause, fix } = wordsOf(problem ?? { kind: "failed", program: "" }, say);
  return cause.endsWith("。") ? cause + fix : `${cause} ${fix}`;
}

/**
 * The panel of a look that did not come. A program the person has not allowed waits for them; one
 * that failed says why by the system's error, when there is one.
 * @param {Document} doc @param {Problem} problem @param {Say} say @param {() => void} again
 * @returns {ErrorPanel}
 */
export function problemPanel(doc, problem, say, again) {
  const { kind, error, log } = problem;
  const title = say.t(`problemTitle.${kind}`);
  const own = wordsOf(problem, say);
  if (kind === "failed" && error !== undefined) return { title, error, retry: again };
  if (kind === "failed") return { title, ...own, ...(log ? { details: log } : {}), retry: again };
  if (kind === "missing") return { title, ...own, tone: "warning", retry: again };
  if (kind === "unsupported") return { title, ...own, tone: "warning", icon: "info" };
  const ask = h(doc, "button", { type: "button", class: "desk-btn" }, say.t("again.ask"));
  ask.addEventListener("click", again);
  return { title, ...own, tone: "attention", icon: "lock", actions: [ask] };
}

/**
 * What a stop could not do: the signal that did not go, and the owners that did not take the request.
 * @param {Document} doc
 * @param {Pick<NonNullable<ReturnType<typeof import("./stops.js").createStops>["review"]>, "trouble" | "why" | "unasked">} review
 * @param {Say} say
 */
export const stopTroubles = (doc, review, { t }) => [
  ...(review.trouble
    ? [errorPanel(doc, { look: "compact", title: t("stop.trouble"), error: review.why })]
    : []),
  ...review.unasked.map(({ name, error }) =>
    errorPanel(doc, {
      ...caught(error, t("stop.unasked", { name })),
      look: "compact",
      tone: "warning",
    }),
  ),
];
