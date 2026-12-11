// The watches' notices: one ui.notify per sample at most, in sentences from the catalogs, never a
// command line. Several changes are one notice that counts them; the desk's open of it
// (desk.notify.open) narrows the window to what it told.

/** @typedef {import("./news.js").News} News */
/** @typedef {import("./model.js").Filters} Filters */

const NOTIFY = Object.freeze({ permission: "ui:notify" });
/** How many notices' rows are kept for the desk's open. */
const KEPT = 20;

/**
 * @param {{
 *   call: (method: string, params: object) => Promise<any>,
 *   say: ReturnType<typeof import("./words.js").createWords>,
 *   narrow: (filters: Filters) => void,
 *   show: () => void,
 *   log: (level: string, message: string, fields?: object) => void,
 * }} deps
 */
export function createNotices({ call, say, narrow, show, log }) {
  const { t } = say;
  /** What each notice narrows the window to, by its id; the newest last. @type {Map<string, Filters>} */
  const kept = new Map();

  const who = (/** @type {import("./model.js").Row | undefined} */ row) => ({
    process: row ? say.process(row) : t("process.other"),
    owner: row ? say.owner(row.owner) : "",
  });

  /** One change in a title and a body. @param {News} one @param {number} now */
  function sentence(one, now) {
    if (one.kind === "left") {
      const { process, project, name } = one;
      const since = Date.parse(process.left?.since ?? "");
      const reason = say.left({ left: process.left, project: project ? { name: project } : null });
      const memory = say.memory(process.rss * 1024);
      const age = say.time(now - since, true);
      return {
        title: t("notice.left", { process: name }),
        body: t("notice.leftBody", { reason, memory, age }),
      };
    }
    const { port, row, project = "" } = one;
    if (one.kind === "freed")
      return { title: t("notice.freed", { port }), body: t("notice.freedBody") };
    if (one.kind === "network")
      return { title: t("notice.network", { port }), body: t("notice.networkBody", who(row)) };
    if (one.kind === "ended")
      return { title: t("notice.ended", { project, port }), body: t("notice.endedBody", who(row)) };
    const title =
      one.kind === "taken" ? t("notice.taken", { port }) : t("notice.started", { project, port });
    return { title, body: t("notice.takenBody", who(row)) };
  }

  /** The ports the changes are of, in order. @param {News[]} news */
  const portsOf = (news) =>
    [...new Set(news.flatMap((one) => (one.kind === "left" ? one.ports : [one.port])))].sort(
      (a, b) => a - b,
    );

  /** Tell the changes of one sample, if any, in one notice. @param {News[]} news @param {number} now */
  async function tell(news, now) {
    if (news.length === 0) return;
    const ports = portsOf(news);
    const [one] = news;
    const said =
      news.length === 1 && one
        ? sentence(one, now)
        : {
            title: t("notice.many", { count: news.length }),
            body:
              ports.length > 0
                ? t("notice.manyBody", { ports: say.list(ports.map(String)) })
                : t("notice.manyLeft"),
          };
    const level = news.length === 1 && one?.kind === "network" ? "warning" : "info";
    const filters = ports.length > 0 ? { ports } : { left: true };
    try {
      const { notificationId } = await call("ui.notify", { ...said, level, scope: NOTIFY });
      kept.set(notificationId, filters);
      if (kept.size > KEPT) kept.delete(/** @type {string} */ (kept.keys().next().value));
    } catch (error) {
      log("warn", "could not tell what a watch saw", { why: String(error) });
    }
  }

  return {
    tell,
    /** The desk's open of one of the app's notices. @param {unknown} notificationId */
    open(notificationId) {
      const filters = typeof notificationId === "string" ? kept.get(notificationId) : undefined;
      if (!filters) return;
      narrow(filters);
      show();
    },
  };
}
