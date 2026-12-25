// Answering an agent's call that waits for approval (ADR 0078): the card's one Allow or Deny, and the
// review's Allow for the card with the others of its kind listed under it (ADR 0542). The queue is
// the controller's: an answered card leaves it here, and the controller moves on.
import { allowAnswer, answeredLabel } from "./approval.js";
import { codeOf, idOf } from "./cards.js";
import { describeCaller } from "./describe.js";

/**
 * @typedef {import("@endue-ai/bridge").PermApprovalData} PermApprovalData
 * @typedef {import("./cards.js").Card} Card
 * @typedef {import("./controller.js").Choice} Choice
 */

const MANAGE = { permission: "perm:manage" };
const APPROVALS = new Set(["once", "task", "always", "app", "deny"]);

/**
 * @param {{ bridge: import("@endue-ai/app-sdk").AppContext["bridge"], t: import("./words.js").Say,
 *   apps(): import("@endue-ai/bridge").AppInfo[], queue: Card[],
 *   reviewing: ReturnType<typeof import("./review.js").createReview>,
 *   settle(card: Card): void, moveOn(said: string): void, busy(on: boolean): void }} deps
 */
export function createApprove({ bridge, t, apps, queue, reviewing, settle, moveOn, busy }) {
  /**
   * Answer an agent's call waiting for approval and advance the queue.
   * @param {PermApprovalData} data
   * @param {Choice} choice
   */
  const approve = async (data, choice) => {
    // The card's one Allow answers the longest the core offers for this call (ADR 0941).
    const picked = choice === "allow" ? allowAnswer(data) : choice;
    if (
      !APPROVALS.has(picked) ||
      (picked === "task" && !data.task) ||
      (picked === "always" && !data.always) ||
      (picked === "app" && !data.untilStopApp)
    )
      return;
    const answer = /** @type {import("@endue-ai/bridge").ApprovalAnswer} */ (picked);
    busy(true);
    let said;
    try {
      const params = { approvalId: data.approvalId, answer, scope: MANAGE };
      await bridge.call("perm.approve", params);
      said = answeredLabel(data, answer, apps(), t);
    } catch (error) {
      said = t("status.answerFailed", {
        name: describeCaller(data.caller, apps(), t).name,
        code: codeOf(error),
      });
    }
    busy(false);
    const card = queue.shift();
    if (card) settle(card);
    moveOn(said);
  };

  /** Allow the reviewed card and the others of its kind listed under it, each as its Allow would. */
  const approveList = async () => {
    const same = reviewing.same(queue);
    const cards = queue.filter(
      (c, i) => i === 0 || (c.kind === "approval" && same.includes(c.data)),
    );
    busy(true);
    const answers = cards.map((card) => {
      const answer = card.kind === "approval" ? allowAnswer(card.data) : "once";
      return bridge.call("perm.approve", { approvalId: idOf(card), answer, scope: MANAGE });
    });
    const failed = (await Promise.allSettled(answers)).find((r) => r.status === "rejected");
    busy(false);
    for (const card of cards) settle(queue.splice(queue.indexOf(card), 1)[0] ?? card);
    const name = describeCaller(cards[0]?.data.caller ?? "", apps(), t).name;
    const code = failed?.status === "rejected" ? codeOf(failed.reason) : "";
    moveOn(
      failed
        ? t("status.answerFailed", { name, code })
        : t("status.approvedList", { count: cards.length, name }),
    );
  };

  return { approve, approveList };
}
