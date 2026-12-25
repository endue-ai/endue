// How agents' acts went in each app (ADR 0900), as the core counted them since the desk started: what
// share of them changed what the app shows, and in a few words what became of the rest.

/**
 * @typedef {{ app: string, sent: number, changed: number, same: number, keptBack: number,
 *   failed: number, asked: number, allowed: number }} AppActs
 * @typedef {import("./words.js").Say} Say
 */

/** `part` of `whole` as a person reads it, cut to a whole percent: 199 of 200 is not all of them. */
export function share(
  /** @type {number} */ part,
  /** @type {number} */ whole,
  /** @type {string} */ language,
) {
  const cut = Math.floor((part * 100) / whole) / 100;
  return new Intl.NumberFormat(language, { style: "percent" }).format(cut);
}

/** Each app as a row, the one used last first, as the core tells them. */
export const tallyRows = (
  /** @type {AppActs[]} */ apps,
  /** @type {Say} */ t,
  /** @type {string} */ language,
) =>
  apps.map(({ app, sent, changed, same, keptBack, failed, asked, allowed }) => {
    // What could not be told is no part of the share, either way.
    const told = changed + same + keptBack + failed;
    const parts = [
      told ? t("tally.worked", { share: share(changed, told, language) }) : null,
      same ? t("tally.same", { count: same }) : null,
      sent > changed + same ? t("tally.unclear", { count: sent - changed - same }) : null,
      keptBack ? t("tally.keptBack", { count: keptBack }) : null,
      failed ? t("tally.failed", { count: failed }) : null,
      asked ? t("tally.asked", { count: asked, allowed }) : null,
    ];
    return {
      name: app,
      count: t("times.count", { count: sent }),
      detail: parts.filter((part) => part !== null).join(" · "),
    };
  });
