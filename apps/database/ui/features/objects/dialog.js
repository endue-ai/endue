// The dialog of an operation on an object (PG-52): where it runs (the connection, its engine and
// its environment tag), its fields and choices, what depends on the object, the notes, and the
// exact script, written again (statements.js) as the person types and chooses (script-dialog.js).

import { el } from "../../dom.js";
import { scriptDialog } from "../../script-dialog.js";
import { t } from "../../strings/index.js";
import { DIALOG } from "./models.js";
import { scriptOf } from "./statements.js";

/**
 * @typedef {import("./models.js").OperationModel} OperationModel
 * @typedef {import("./sql-postgres.js").Dependent} Dependent
 */

/** What depends on the object: what blocks a plain DROP first, then what goes with it. */
function dependentsOf(/** @type {Document} */ doc, /** @type {OperationModel} */ model) {
  const found = model.dependents;
  if (!found) return undefined;
  const items = (/** @type {Dependent[]} */ list) =>
    el(
      doc,
      "ul",
      { class: "object-dependents" },
      ...list.map((d) =>
        el(doc, "li", {}, el(doc, "span", { class: "hint" }, d.kind), ` ${d.name}`),
      ),
    );
  const { blocking, along, more } = found;
  const heading = (/** @type {number} */ n) =>
    t("features.objects.dialog.objectsDependOnIt", { count: n });
  return el(
    doc,
    "section",
    {
      class: blocking.length ? "object-depends blocking" : "object-depends",
      "aria-label": t("features.objects.dialog.whatDependsOnIt"),
    },
    blocking.length
      ? el(doc, "h3", {}, heading(blocking.length))
      : el(doc, "p", { class: "hint" }, t("features.objects.dialog.nothingElseDependsOnIt")),
    blocking.length ? items(blocking) : undefined,
    along.length ? el(doc, "h3", {}, t("features.objects.dialog.goesWithIt")) : undefined,
    along.length ? items(along) : undefined,
    more
      ? el(
          doc,
          "p",
          { class: "hint" },
          t("features.objects.dialog.andMore", { more: String(more) }),
        )
      : undefined,
  );
}

/**
 * @param {Document} doc
 * @param {OperationModel} model
 * @param {(answer?: unknown) => void} done
 */
export function operationDialog(doc, model, done) {
  return scriptDialog(
    doc,
    model,
    {
      prefix: "object",
      form: DIALOG,
      rows: 3,
      words: {
        cancel: t("features.objects.dialog.cancel"),
        options: t("features.objects.dialog.options"),
        runs: t("features.objects.dialog.runs"),
      },
      script: (answers) => scriptOf(model.engine, model.op, model.target, model.facts, answers),
      part: dependentsOf(doc, model),
    },
    done,
  );
}
