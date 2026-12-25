// The cards waiting for the person (a permission prompt or an agent's approval): what the page keeps
// of them and how they are told apart.

/**
 * @typedef {import("@endue-ai/bridge").PermPromptData} PermPromptData
 * @typedef {import("@endue-ai/bridge").PermApprovalData} PermApprovalData
 * @typedef {{ kind: "prompt", data: PermPromptData } | { kind: "approval", data: PermApprovalData }} Card
 */

/** The code of a failed bridge call, "error" when it has none. */
export const codeOf = (/** @type {unknown} */ error) =>
  /** @type {{ code?: string }} */ (error)?.code ?? "error";

/** The id a card answers by. */
export const idOf = (/** @type {Card} */ c) =>
  c.kind === "prompt" ? c.data.promptId : c.data.approvalId;

/** The well-formed waiting cards the page kept. @returns {Card[]} */
export const cardsOf = (/** @type {unknown} */ kept) =>
  (Array.isArray(kept) ? kept : []).filter(
    (c) =>
      (c?.kind === "prompt" && typeof c.data?.promptId === "string") ||
      (c?.kind === "approval" && typeof c.data?.approvalId === "string"),
  );

/** Whether two cards ask the same. @param {Card} a @param {Card} b */
export const sameCard = (a, b) => a.kind === b.kind && idOf(a) === idOf(b);

/** The cards of what the core says waits now (perm.pending): the questions, then the approvals.
 * @param {import("@endue-ai/bridge").PermPendingResult} answer @returns {Card[]} */
export const pendingCards = ({ prompts, approvals }) => [
  ...prompts.map((data) => /** @type {const} */ ({ kind: "prompt", data })),
  ...approvals.map((data) => /** @type {const} */ ({ kind: "approval", data })),
];
