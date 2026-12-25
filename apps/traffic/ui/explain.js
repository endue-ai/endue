// "What is this?" for a destination: four values go to the desk's brain with brain.ask, after the
// person's yes, each time: the program's name, the owner's kind, the network's organisation and the
// country. Never an address, a port, a folder, a command line, a run or a project. The answer comes back
// as a tool call's arguments; with no brain, it throws what the desk said of it.

export const SCOPE = Object.freeze({ permission: "brain:ask" });
const WAIT_MS = 90_000;

export const EXPLAIN_TOOL = Object.freeze({
  name: "explain_destination",
  description: "Say what a place a program on this computer connects to is likely to be.",
  schema: {
    type: "object",
    properties: {
      summary: {
        type: "string",
        maxLength: 600,
        description:
          "What the destination likely is and why the program talks to it, in two or three plain sentences.",
      },
    },
    required: ["summary"],
    additionalProperties: false,
  },
});

/** @type {Record<string, string>} */
const LANGUAGES = {
  en: "English",
  ko: "Korean",
  ja: "Japanese",
  zh: "Simplified Chinese",
  fr: "French",
  de: "German",
};

/**
 * The four values a question sends, and nothing else.
 * @param {import("./view.js").Row} row
 * @returns {{ program: string | null, owner: string, network: string | null, country: string | null }}
 */
export function payloadOf(row) {
  const { owner } = row;
  const named = row.processes[0]?.process ?? owner.agent ?? owner.program ?? owner.name ?? null;
  const where = row.where && typeof row.where === "object" ? row.where : undefined;
  return {
    // A name, never a path.
    program: named ? (named.split(/[\\/]/).at(-1) ?? null) : null,
    owner: owner.kind,
    network: where?.network?.organisation ?? null,
    country: where?.country ?? null,
  };
}

/** @param {ReturnType<typeof payloadOf>} payload @param {string} language */
export const promptFor = (payload, language) =>
  [
    "A program on a person's computer connects to a place on the internet. Say what that place likely is and why the program would talk to it.",
    `Answer in ${LANGUAGES[language] ?? "English"}. Be plain and calm; say when you cannot tell.`,
    `Facts:\n${JSON.stringify(payload, null, 2)}`,
  ].join("\n\n");

/**
 * @param {{ call(method: string, params: any): Promise<any>,
 *   onEvent(listener: (event: { event: string, data: any }) => void): () => void }} bridge
 * @param {Pick<import("./sampler.js").Clock, "setTimeout" | "clearTimeout">} clock
 */
export function createExplainer(bridge, clock) {
  /** @type {Map<string, (data: any) => void>} */
  const waiting = new Map();
  /** @type {Map<string, any>} */
  const early = new Map();
  bridge.onEvent((event) => {
    if (event.event !== "brain.turn") return;
    const data = event.data;
    if (!["completed", "error", "offline"].includes(data?.kind)) return;
    const settle = waiting.get(data.turnId);
    if (settle) settle(data);
    else early.set(data.turnId, data);
  });

  /**
   * Ask, after the yes: the answer's sentences. It throws when there is no brain, it is off or it said no.
   * @param {ReturnType<typeof payloadOf>} payload @param {string} language @param {string} reason
   * @returns {Promise<string>}
   */
  async function explain(payload, language, reason) {
    const params = {
      prompt: promptFor(payload, language),
      tool: EXPLAIN_TOOL,
      scope: { ...SCOPE },
    };
    /** @type {{ turnId: string }} */
    const { turnId } = await bridge
      .call("brain.ask", params)
      .catch(async (/** @type {any} */ error) => {
        if (error?.code !== "permission_denied") throw error;
        const answer = await bridge.call("perm.request", { permission: { ...SCOPE }, reason });
        if (!answer?.granted) throw error;
        return bridge.call("brain.ask", params);
      });
    const data = await new Promise((resolve) => {
      const finish = (/** @type {any} */ d) => {
        clock.clearTimeout(timer);
        waiting.delete(turnId);
        resolve(d);
      };
      const timer = clock.setTimeout(() => finish(null), WAIT_MS);
      waiting.set(turnId, finish);
      const kept = early.get(turnId);
      if (kept) {
        early.delete(turnId);
        finish(kept);
      }
    });
    const summary =
      /** @type {any} */ (data)?.kind === "completed"
        ? /** @type {any} */ (data).structured?.summary
        : undefined;
    if (typeof summary === "string" && summary.trim()) return summary.trim();
    const said = /** @type {any} */ (data)?.message ?? /** @type {any} */ (data)?.kind;
    throw new Error(`brain.ask: ${data ? said : "no answer in time"}`);
  }
  return { explain };
}
