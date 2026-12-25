// A folder of the explorer as the person reads it. Its name in the folders' tables (common.js,
// pg/index.js) stays the same in every language: the rows' keys are made of it. No DOM.

import { t } from "../strings/index.js";

const FOLDERS = /** @type {Record<string, string>} */ ({
  Tables: "schema.folders.tables",
  Views: "schema.folders.views",
  "Materialized views": "schema.folders.materializedViews",
  Sequences: "schema.folders.sequences",
  Routines: "schema.folders.routines",
  Events: "schema.folders.events",
  Keys: "schema.folders.keys",
  "Foreign keys": "schema.folders.foreignKeys",
  Indexes: "schema.folders.indexes",
  Triggers: "schema.folders.triggers",
  Types: "schema.folders.types",
  Aggregates: "schema.folders.aggregates",
  Operators: "schema.folders.operators",
  Collations: "schema.folders.collations",
  "Text search": "schema.folders.textSearch",
  Partitions: "schema.folders.partitions",
  Inherits: "schema.folders.inherits",
  Policies: "schema.folders.policies",
  Rules: "schema.folders.rules",
  Extensions: "schema.folders.extensions",
  "Foreign data wrappers": "schema.folders.foreignDataWrappers",
  "Foreign servers": "schema.folders.foreignServers",
  "User mappings": "schema.folders.userMappings",
  Publications: "schema.folders.publications",
  Subscriptions: "schema.folders.subscriptions",
  "Event triggers": "schema.folders.eventTriggers",
  Casts: "schema.folders.casts",
  Languages: "schema.folders.languages",
  Roles: "schema.folders.roles",
  Tablespaces: "schema.folders.tablespaces",
});

export const folderLabel = (/** @type {string} */ folder) => t(FOLDERS[folder] ?? folder);
