// The import dialog (PG-15): what the file is, and a row per entry with what importing it does:
// added, a change (the fields it changes), already here (skipped, no box) or a name taken here
// (unticked; ticked, the name it is added under). The names follow the ticks. Import answers the
// ticked rows' indexes; Cancel and Escape nothing; nothing ticked holds the button.

import { el } from "../../dom.js";
import { number, t } from "../../strings/index.js";
import { checkRow, pickList } from "./pick-list.js";
import { applyImport } from "./plan.js";

/** @typedef {import("./transfer.js").ImportModel} ImportModel */

/** What importing a row does, as the message that says it. */
const KINDS = {
  add: "features.connectionsFile.importForm.new",
  change: "features.connectionsFile.importForm.kindChanges",
  same: "features.connectionsFile.importForm.alreadyHere",
  taken: "features.connectionsFile.importForm.nameTaken",
};

/** What the row's line says after its name. */
function whatOf(/** @type {import("./plan.js").Row} */ row) {
  if (row.kind === "change")
    return t("features.connectionsFile.importForm.changes", {
      value: String(row.changes.join(", ")),
    });
  if (row.kind === "same") return t("features.connectionsFile.importForm.alreadyHereSkipped");
  if (row.kind === "taken")
    return t("features.connectionsFile.importForm.aConnectionHereIsNamed", {
      was: String(row.was),
    });
  return t("features.connectionsFile.importForm.added");
}

/** The line under the title: what kind of file, and how many entries. */
function aboutOf(/** @type {ImportModel} */ model) {
  const count = model.rows.length;
  if (model.kind === "service")
    return t("features.connectionsFile.importForm.aPostgresqlServiceFileServiceEach", {
      count,
    });
  const version = String(model.version);
  return model.exported
    ? t("features.connectionsFile.importForm.aConnectionsFileExported", {
        version,
        at: model.exported.slice(0, 10),
        count,
      })
    : t("features.connectionsFile.importForm.aConnectionsFileVersionConnectionNothing", {
        version,
        count,
      });
}

/**
 * @param {Document} doc
 * @param {ImportModel} model
 * @param {(answer?: unknown) => void} done
 */
export function importDialog(doc, model, done) {
  /** @type {HTMLElement[]} */
  const named = [];
  const rows = model.rows.map((row, i) => {
    const as = el(doc, "span", { class: "connections-as", "data-part": "as" });
    named.push(as);
    return checkRow(
      doc,
      {
        value: String(i),
        name: row.conn.name,
        on: row.ticked,
        off: row.kind === "same",
        kind: row.kind,
      },
      el(doc, "span", { class: "connections-kind" }, t(KINDS[row.kind])),
      el(
        doc,
        "span",
        { class: "connections-detail" },
        whatOf(row),
        as,
        ...row.notes.map((n) => ` ${n}`),
      ),
    );
  });
  const submit = /** @type {HTMLButtonElement} */ (
    el(
      doc,
      "button",
      { type: "submit", class: "desk-btn desk-btn-primary" },
      t("features.connectionsFile.importForm.import"),
    )
  );
  const ticked = () =>
    rows.filter((r) => r.box.checked && !r.box.disabled).map((r) => Number(r.box.value));
  const list = pickList(doc, {
    label: t("features.connectionsFile.importForm.connections"),
    rows,
    count: (n) =>
      t("features.connectionsFile.importForm.toImport", { n: number(n), all: number(rows.length) }),
    follow: () => {
      const kept = applyImport(model.local, model.rows, ticked());
      for (const as of named) as.textContent = "";
      for (const k of kept) {
        const row = model.rows[k.index];
        const as = named[k.index];
        if (row && as && k.conn.name !== row.conn.name)
          as.textContent = t("features.connectionsFile.importForm.importedAs", {
            name: String(k.conn.name),
          });
      }
      submit.disabled = kept.length === 0;
    },
  });
  const cancel = el(
    doc,
    "button",
    { type: "button", class: "desk-btn desk-btn-quiet" },
    t("features.connectionsFile.importForm.cancel"),
  );
  cancel.addEventListener("click", () => done());
  const form = /** @type {HTMLFormElement} */ (
    el(
      doc,
      "form",
      { class: "dialog wide connections-file", "aria-labelledby": "connections-import-title" },
      el(
        doc,
        "h2",
        { id: "connections-import-title" },
        t("features.connectionsFile.importForm.importConnectionsFrom", {
          file: String(model.file),
        }),
      ),
      el(doc, "p", { class: "hint" }, aboutOf(model)),
      list.node,
      el(doc, "p", { class: "buttons" }, cancel, submit),
    )
  );
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const chosen = ticked();
    if (chosen.length) done({ ticked: chosen });
  });
  list.update();
  return form;
}
