// An object's kind (the catalog's English word: `table`, `materialized view`) in the language in
// force, for a list, a title or a sentence; a kind not listed here as it is.

import { t } from "../strings/index.js";

const WORDS = /** @type {Record<string, string>} */ ({
  aggregate: "navigate.kindWord.aggregate",
  alias: "navigate.kindWord.alias",
  check: "features.objects.kinds.checkConstraint",
  column: "navigate.kindWord.column",
  comment: "navigate.kindWord.comment",
  constant: "navigate.kindWord.constant",
  constraint: "navigate.kindWord.constraint",
  cursor: "navigate.kindWord.cursor",
  database: "navigate.kindWord.database",
  default: "navigate.kindWord.default",
  domain: "navigate.kindWord.domain",
  enum: "navigate.kindWord.enum",
  event: "features.objects.kinds.event",
  extension: "navigate.kindWord.extension",
  "foreign key": "features.objects.kinds.foreignKey",
  "foreign table": "features.objects.kinds.foreignTable",
  function: "features.objects.kinds.function",
  index: "features.objects.kinds.index",
  "materialized view": "features.objects.kinds.materializedView",
  "partitioned table": "navigate.kindWord.partitionedTable",
  policy: "navigate.kindWord.policy",
  "primary key": "features.objects.kinds.primaryKey",
  procedure: "features.objects.kinds.procedure",
  rule: "navigate.kindWord.rule",
  schema: "features.objects.kinds.schema",
  sequence: "features.objects.kinds.sequence",
  subquery: "navigate.kindWord.subquery",
  table: "features.objects.kinds.table",
  trigger: "features.objects.kinds.trigger",
  type: "navigate.kindWord.type",
  unique: "features.objects.kinds.uniqueConstraint",
  variable: "navigate.kindWord.variable",
  view: "features.objects.kinds.view",
});

export const kindWord = (/** @type {string} */ kind) => (WORDS[kind] ? t(WORDS[kind]) : kind);
