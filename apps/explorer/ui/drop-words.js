// What a drop or a paste says: its success as a sentence, and a failed step as a Failure the page words
// in the desk's language (its English `message` is what an agent reads).
import { nameOf } from "./tree.js";
import { Failure, note, plain } from "./words.js";

/** @typedef {"copy" | "move"} Placing */

const codeOf = (/** @type {unknown} */ error) =>
  /** @type {{ code?: string }} */ (error)?.code ?? "error";

/** @param {Array<{ from: string, how: Placing }>} plan @param {string} folder */
export function said(plan, folder) {
  const [verb, id] = plan.every((s) => s.how === "copy")
    ? ["Copied", "copied"]
    : plan.every((s) => s.how === "move")
      ? ["Moved", "moved"]
      : ["Put", "put"];
  const what =
    plan.length === 1
      ? nameOf(plan[0]?.from ?? "")
      : note("items", { count: plan.length }, `${plan.length} items`);
  const to = nameOf(folder);
  return note(`said.${id}.drop`, { what, folder: to }, `${verb} ${plain(what)} to ${to}.`);
}

/** A container's file dropped on a desk without Docker's copy-out (#1760). @param {string} folder */
export const noDocker = (folder) =>
  new Failure(
    "drop.noDocker",
    { folder: nameOf(folder) },
    `Docker is not available, so nothing was copied to ${nameOf(folder)}.`,
  );

/** The sentence for a failed step. @param {unknown} error */
export function failure(
  error,
  /** @type {"copy" | "move"} */ verb,
  /** @type {string} */ path,
  /** @type {string} */ folder,
) {
  const name = nameOf(path);
  const to = nameOf(folder);
  switch (codeOf(error)) {
    case "permission_denied":
      return new Failure(
        `drop.denied.${verb}`,
        { name, folder },
        `Not allowed to ${verb} ${name} to ${folder}.`,
      );
    case "already_exists":
      return new Failure("error.inFolder", { name, folder: to }, `${name} is already in ${to}.`);
    case "not_found":
      return new Failure("drop.gone", { name }, `${name} is not there any more.`);
    case "unsupported":
      // A desk with no trash cannot replace: the entry there stays as it is.
      return /** @type {{ method?: string }} */ (error)?.method === "fs.trash"
        ? new Failure(
            "drop.noTrash",
            { name, folder: to },
            `${name} in ${to} was not replaced: there is no trash to put it in.`,
          )
        : new Failure(`drop.unsupported.${verb}`, { name }, `This desk cannot ${verb} ${name}.`);
    default:
      return new Failure(
        `drop.failed.${verb}`,
        { name, code: codeOf(error) },
        `Could not ${verb} ${name}: ${codeOf(error)}.`,
      );
  }
}
