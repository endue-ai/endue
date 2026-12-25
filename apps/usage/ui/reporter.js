// The reporter's card (#864) for an account whose program states its limits only to its status line:
// offered where the plan says it applies, its change to the program's settings shown line by line,
// installed only on the person's press with the text they reviewed, and removed from the same card.
import { el } from "./dom.js";
import { WRITES } from "./source.js";

/**
 * The lines that differ between two texts: what both start and end with is left out.
 * @param {string} before
 * @param {string} after
 */
export function diff(before, after) {
  const [a, b] = [before.split("\n"), after.split("\n")];
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start += 1;
  let end = 0;
  while (
    end < a.length - start &&
    end < b.length - start &&
    a[a.length - 1 - end] === b[b.length - 1 - end]
  )
    end += 1;
  return {
    line: start + 1,
    removed: a.slice(start, a.length - end),
    added: b.slice(start, b.length - end),
  };
}

/**
 * @param {Document} doc
 * @param {{
 *   say: import("./words.js").Words,
 *   run: (id: string, args: Record<string, unknown>) => Promise<unknown>,
 *   plans: () => Promise<void>,
 *   draw: () => void,
 * }} deps `plans` reads the plans again; `draw` draws the page again
 */
export function createReporter(doc, { say, run, plans, draw }) {
  const { t } = say;
  /** Per account: the review open, or what went wrong last. @type {Map<string, { open?: boolean, failed?: string, busy?: boolean }>} */
  const cards = new Map();
  const of = (/** @type {string} */ id) => cards.get(id) ?? {};
  const set = (/** @type {string} */ id, /** @type {object} */ next) => {
    cards.set(id, { ...of(id), ...next });
    draw();
  };

  /** @param {import("./board.js").Board} one @param {import("./app.js").Plan} plan */
  async function act(one, plan) {
    set(one.id, { busy: true, failed: undefined });
    try {
      if (plan.installed) await run(WRITES.remove, { agent: one.agent, account: one.id });
      else
        await run(WRITES.install, { agent: one.agent, account: one.id, before: plan.before ?? "" });
      cards.set(one.id, {});
    } catch (error) {
      const code = /** @type {{ code?: string }} */ (error)?.code;
      cards.set(one.id, {
        failed: code === "invalid_params" ? t("reporter.moved") : t("reporter.failed"),
      });
    }
    await plans();
  }

  /** @param {import("./app.js").Plan} plan */
  function change(plan) {
    const { line, removed, added } = diff(plan.before ?? "", plan.after ?? "");
    const lines = [
      ...removed.map((text) => el(doc, "del", {}, `- ${text}`)),
      ...added.map((text) => el(doc, "ins", {}, `+ ${text}`)),
    ];
    return el(
      doc,
      "figure",
      { class: "change" },
      el(doc, "figcaption", {}, t("reporter.where", { path: plan.path ?? "", line })),
      el(doc, "pre", { class: "desk-code" }, ...lines.flatMap((node) => [node, "\n"])),
    );
  }

  /**
   * The card of `one`, or nothing where no reporter is offered.
   * @param {import("./board.js").Board} one
   */
  function card(one) {
    const plan = one.reporter;
    if (!plan?.supported) return undefined;
    const state = of(one.id);
    const installed = plan.installed;
    const words = installed
      ? {
          title: t("reporter.installed"),
          body: t("reporter.installedBody"),
          review: t("reporter.reviewRemove"),
          yes: t("reporter.remove"),
        }
      : {
          title: t("reporter.offer"),
          body: t("reporter.offerBody"),
          review: t("reporter.review"),
          yes: t("reporter.install"),
        };
    const box = el(doc, "div", {
      class: "desk-callout reporter",
      "data-tone": state.failed ? "danger" : "info",
      "data-account": one.id,
    });
    const body = el(
      doc,
      "div",
      { class: "desk-callout-body" },
      el(doc, "strong", { class: "desk-callout-title" }, words.title),
      el(doc, "p", {}, words.body),
    );
    if (state.failed) body.append(el(doc, "p", { role: "alert" }, state.failed));
    box.append(body);
    const actions = el(doc, "p", { class: "desk-callout-action" });
    if (state.open) {
      body.append(change(plan));
      const yes = el(
        doc,
        "button",
        {
          type: "button",
          class: installed ? "desk-btn desk-btn-danger" : "desk-btn desk-btn-primary",
          disabled: state.busy,
          "data-act": installed ? "remove" : "install",
        },
        words.yes,
      );
      yes.addEventListener("click", () => void act(one, plan));
      const no = el(
        doc,
        "button",
        { type: "button", class: "desk-btn", "data-act": "cancel" },
        t("reporter.cancel"),
      );
      no.addEventListener("click", () => set(one.id, { open: false }));
      actions.append(yes, no);
    } else {
      const review = el(
        doc,
        "button",
        { type: "button", class: "desk-btn", "data-act": "review" },
        words.review,
      );
      review.addEventListener("click", () => set(one.id, { open: true, failed: undefined }));
      actions.append(review);
    }
    box.append(actions);
    return box;
  }

  return { card };
}
