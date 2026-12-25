// A rule's notice on the desk (ui.notify, ADR 0113): a sentence from the catalogs naming the program,
// its owner, the network's organisation and the country, never a command line, and the address only
// when `endue.traffic.notice-addresses` is on. Several destinations in one look are one notice that
// counts them. The desk's click (desk.notify.open) names the notice, so the destination it is about.
import { WARNING } from "./rules.js";

const NOTIFY = Object.freeze({ permission: "ui:notify" });
/** How many notices are remembered for the desk's click. */
const REMEMBERED = 200;
/** How much of a run's prompt names it. */
const PROMPT = 60;

/**
 * What a rule found: an owner, its usual set, and the destinations, the first one named.
 * @typedef {{ rule: import("./rules.js").Rule, set: string,
 *   owner: import("@endue-ai/owners/types.js").Owner, process: string | null,
 *   destinations: Array<{ address: string, where: import("./places.js").Answer | undefined }>,
 *   run?: { agent?: string, prompt?: string }, bytes?: number }} Hit
 */

/** A run's prompt as it names the run: its first line, cut. */
export function promptLine(/** @type {string | undefined} */ prompt) {
  const line =
    (prompt ?? "")
      .split("\n")
      .find((one) => one.trim() !== "")
      ?.trim() ?? "";
  return line.length > PROMPT ? `${line.slice(0, PROMPT - 1)}…` : line;
}

/**
 * @param {{
 *   bridge: { call(method: string, params: any): Promise<any> },
 *   say: ReturnType<typeof import("./words.js").createWords>,
 *   addresses: () => boolean,
 *   days: () => number,
 *   minutes: () => number,
 * }} deps `addresses` is whether a notice may carry the address
 */
export function createNotices({ bridge, say, addresses, days, minutes }) {
  const { t } = say;
  /** The destination each notice is about, by its id. @type {Map<string, { owner: Hit["owner"], address: string }>} */
  const sent = new Map();

  /** The words of a hit. @param {Hit} hit */
  function wordsOf(hit) {
    const [first] = hit.destinations;
    const where = first?.where && typeof first.where === "object" ? first.where : undefined;
    const owner = say.owner(hit.owner);
    const values = {
      owner,
      program: hit.process ?? owner,
      network: say.network(where) ?? t("notice.someNetwork"),
      country: where?.country ? say.country(where.country) : t("notice.someCountry"),
      days: days(),
      minutes: minutes(),
      amount: say.bytes(hit.bytes ?? 0),
      agent: hit.run?.agent ?? owner,
      prompt: promptLine(hit.run?.prompt),
    };
    const more = hit.destinations.length - 1;
    const body = [
      t(`notice.${hit.rule}.body`, values),
      ...(addresses() && first ? [t("notice.address", { address: first.address })] : []),
      ...(more > 0 ? [t("notice.more", { count: more })] : []),
    ];
    return { title: t(`notice.${hit.rule}.title`, values), body: body.join(" ") };
  }

  return {
    wordsOf,
    /** Tell the person. @param {Hit} hit */
    async tell(hit) {
      const level = WARNING.has(hit.rule) ? "warning" : "info";
      const answer = await bridge
        .call("ui.notify", { ...wordsOf(hit), level, scope: { ...NOTIFY } })
        .catch(() => undefined);
      const id = answer?.notificationId;
      const [first] = hit.destinations;
      if (typeof id !== "string" || !first) return;
      sent.set(id, { owner: hit.owner, address: first.address });
      if (sent.size > REMEMBERED) sent.delete(/** @type {string} */ (sent.keys().next().value));
    },
    /** The destination a notice is about. @param {unknown} id */
    opened: (id) => (typeof id === "string" ? sent.get(id) : undefined),
  };
}
