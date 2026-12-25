// endue.ports.stop: an agent's (or the palette's) stop. The core's approval card comes first, as the
// command is irreversible; then the same review as the person's opens, and nothing is signalled
// before its Stop. A refusal, a start time that is not the process's and Cancel all answer an error.

/** Who asked, as the record names them: the person, or the agent or app the call was made for. */
export const askerOf = (
  /** @type {{ caller?: string, onBehalfOf?: string } | undefined} */ from,
) => {
  const caller = from?.onBehalfOf ?? from?.caller;
  return !caller || caller === "desk" ? "person" : caller;
};

/** A refusal as a command answers it: the sentence, and its code. */
class Refusal extends Error {
  /** @param {string} code @param {string} sentence */
  constructor(code, sentence) {
    super(sentence);
    this.code = code;
  }
}

/**
 * @param {{
 *   stops: ReturnType<typeof import("./stops.js").createStops>,
 *   newest: () => Promise<unknown>,
 *   t: (id: string, params?: Record<string, string | number>) => string,
 * }} app
 * @returns {Record<string, (args: any, from?: any) => any>}
 */
export function stopCommandOf({ stops, newest, t }) {
  return {
    "endue.ports.stop": async (args, from) => {
      const { pid, started, tree } = args ?? {};
      if (!Number.isSafeInteger(pid) || pid < 1) throw new Error(t("wrong.pid"));
      if (typeof started !== "string" || started === "") throw new Error(t("wrong.started"));
      if (tree !== undefined && typeof tree !== "boolean") throw new Error(t("wrong.tree"));
      await newest();
      const outcome = await stops.open([{ pid, started }], { asker: askerOf(from), tree: !!tree });
      if ("refused" in outcome) throw new Refusal(outcome.refused, outcome.sentence);
      return outcome;
    },
  };
}
