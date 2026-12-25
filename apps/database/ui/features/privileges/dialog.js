// The dialog of every privileges change (PG-54): where it runs (the connection and its environment
// tag), its fields (a password in a hidden field) and choices, the notes, and the exact script,
// written again (script.js) as the person types, a password masked (script-dialog.js).

import { scriptDialog } from "../../script-dialog.js";
import { t } from "../../strings/index.js";
import { DIALOG } from "./models.js";
import { scriptOf } from "./script.js";

/**
 * @param {Document} doc
 * @param {import("./models.js").ChangeModel} model
 * @param {(answer?: unknown) => void} done
 */
export function privilegesDialog(doc, model, done) {
  return scriptDialog(
    doc,
    model,
    {
      prefix: "privileges",
      form: DIALOG,
      rows: 2,
      words: {
        cancel: t("features.privileges.dialog.cancel"),
        options: t("features.privileges.dialog.options"),
        runs: t("features.privileges.dialog.runs"),
      },
      script: (answers) => scriptOf(model, answers),
    },
    done,
  );
}
