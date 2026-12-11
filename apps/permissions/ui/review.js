// endue.permissions.review { approval } (ADR 0542): the approval's own card in front, with every
// other waiting approval of the same command and scope listed under it, so the person approves the
// list at once or opens one of them as its own card. Only this app sees an approval's scope, so the
// grouping is here; Fleet's Review runs it and approves nothing itself.

/**
 * @typedef {import("@endue-ai/bridge").PermApprovalData} PermApprovalData
 * @typedef {import("./cards.js").Card} Card
 * @typedef {import("@endue-ai/app-sdk").AppCommands} AppCommands
 */

/** What makes two approvals one kind: the same act, on the same target, under the same scope. */
export const kindOf = (/** @type {PermApprovalData} */ data) =>
  JSON.stringify([data.action, data.target, data.permission]);

/** The review in force: which approval was brought to the front, and whether it came alone. */
export function createReview() {
  /** @type {string | null} */
  let front = null;
  let alone = false;
  return {
    /**
     * Bring approval `id` to the front of `queue`; false when it does not wait there.
     * @param {Card[]} queue
     * @param {string} id
     * @param {boolean} [only] its own card, without the others of its kind
     */
    bring(queue, id, only = false) {
      const at = queue.findIndex((c) => c.kind === "approval" && c.data.approvalId === id);
      if (at < 0) return false;
      const [card] = queue.splice(at, 1);
      if (card) queue.unshift(card);
      front = id;
      alone = only;
      return true;
    },
    /**
     * The others of the front card's kind, while it is the one reviewed.
     * @param {Card[]} queue
     * @returns {PermApprovalData[]}
     */
    same(queue) {
      const [first] = queue;
      if (first?.kind !== "approval" || first.data.approvalId !== front || alone) return [];
      const kind = kindOf(first.data);
      return queue
        .slice(1)
        .flatMap((c) => (c.kind === "approval" && kindOf(c.data) === kind ? [c.data] : []));
    },
  };
}

/**
 * Answer `endue.permissions.review { approval, alone? }` with `review`, for the person only.
 * @param {{ commands: Pick<AppCommands, "on"> }} ctx
 * @param {(id: string, alone: boolean) => boolean} review
 */
export function wireReview({ commands }, review) {
  commands.on(
    "endue.permissions.review",
    (/** @type {Record<string, unknown> | undefined} */ args, from) => {
      for (const caller of [from?.caller ?? "", from?.onBehalfOf ?? ""])
        if (caller.startsWith("agent:") || caller.startsWith("mcp:"))
          throw new Error(`Only the person reviews an approval; ${caller} may not.`);
      const id = args?.approval;
      if (typeof id !== "string" || id === "")
        throw new Error("Which approval? Give its id as approval.");
      if (!review(id, args?.alone === true))
        throw new Error(`${id} no longer waits for an answer.`);
      return { shown: true };
    },
  );
}
