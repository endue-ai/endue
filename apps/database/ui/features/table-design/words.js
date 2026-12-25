import { t } from "../../strings/index.js";
// What the table form's script says about its dangerous steps (PG-51): each a `-- ` line above its
// statement, part of the script that runs and that opens in a console. Pure.

export const MARKS = {
  get rewrite() {
    return t("features.tableDesign.words.rewritesTheWholeTableReadsAnd");
  },
  get notNull() {
    return t("features.tableDesign.words.readsEveryRowWhileReadsAnd");
  },
  get check() {
    return t("features.tableDesign.words.readsEveryRowWhileReadsAnd2");
  },
  get foreign() {
    return t("features.tableDesign.words.readsEveryRowWhileWritesTo");
  },
  get primary() {
    return t("features.tableDesign.words.buildsAUniqueIndexWhileWrites");
  },
  get unique() {
    return t("features.tableDesign.words.buildsAUniqueIndexWhileWrites2");
  },
  get index() {
    return t("features.tableDesign.words.buildsWhileWritesToTheTable");
  },
  get concurrently() {
    return t("features.tableDesign.words.concurrentlyRunsAfterTheTransactionOn");
  },
  get volatile() {
    return t("features.tableDesign.words.aVolatileDefaultRandomClockTimestamp");
  },
  get newNotNull() {
    return t("features.tableDesign.words.failsIfTheTableHasRows");
  },
  get identity() {
    return t("features.tableDesign.words.itsSequenceStartsAtWhenThe");
  },
  get partitioned() {
    return t("features.tableDesign.words.rowsGoIntoItsPartitionsCreate");
  },
};

/** A dropped column's mark. */
export const dropsColumn = (/** @type {string} */ name) =>
  t("features.tableDesign.words.dropsColumnAndItsDataFor", { name: String(name) });

/** A type change's mark. */
export const converts = (/** @type {string[]} */ names) =>
  t("features.tableDesign.words.failsIfAValueOfDoes", { value: String(names.join(", ")) });

/** Why a type change is not written as it would need to be. */
export const needsUsing = (
  /** @type {string} */ column,
  /** @type {string} */ from,
  /** @type {string} */ to,
) =>
  t("features.tableDesign.words.postgresqlHasNoAutomaticCastFrom", {
    from: String(from),
    to: String(to),
    column: String(column),
  });
