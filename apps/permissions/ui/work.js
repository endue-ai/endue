// What the approval card says of a command line Eris runs in her conversation's folder (ADR 0892):
// each thing about it that is the person's to decide, every host and path it reaches beyond the
// folder, and what she says it is for.

/**
 * @typedef {import("./words.js").Say} Say
 * @typedef {import("@endue-ai/bridge").ApprovalWork} ApprovalWork
 */

/**
 * The waits that say themselves: `outside` is said by its hosts and paths, `level` is no reason.
 * @type {Partial<Record<import("@endue-ai/bridge").ApprovalWait, string>>}
 */
const SAYS = {
  elevates: "approval.work.elevates",
  system: "approval.work.system",
  deletes: "approval.work.deletes",
  discards: "approval.work.discards",
  sends: "approval.work.sends",
  unconfined: "approval.work.unconfined",
  rule: "approval.work.rule",
};

/**
 * A sentence for each, in the order the core gives them; none for any other held call.
 * @param {ApprovalWork | undefined} work
 * @param {Say} t
 * @param {string} [locale]
 * @returns {string[]}
 */
export function workNotes(work, t, locale = "en") {
  if (!work) return [];
  const list = (/** @type {string[]} */ names) =>
    new Intl.ListFormat(locale, { type: "conjunction" }).format(names);
  const notes = work.waits.flatMap((wait) => {
    const id = SAYS[wait];
    return id ? [t(id)] : [];
  });
  if (work.hosts?.length) {
    const hosts = work.hosts.map((h) => (h === "localhost" ? t("approval.work.local") : h));
    notes.push(t("approval.work.hosts", { hosts: list(hosts) }));
  }
  if (work.write?.length) notes.push(t("approval.work.writes", { paths: list(work.write) }));
  if (work.read?.length) notes.push(t("approval.work.reads", { paths: list(work.read) }));
  if (work.why) notes.push(t("approval.work.why", { why: work.why }));
  return notes;
}
