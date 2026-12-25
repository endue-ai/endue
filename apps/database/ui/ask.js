// Asking the person through the desk's palette: a pick from items (or a free answer), and a Yes or
// No with the reasons under Yes. A cancelled pick is no answer; a palette that is off says so.
// No DOM.

import { codeOf } from "./answer.js";
import { t } from "./strings/index.js";

/**
 * @typedef {{ id: string, label: string, detail?: string }} Item
 * @typedef {(title: string, items: Item[], free?: boolean, placeholder?: string) => Promise<string | undefined>} Pick
 */

/** @param {{ run(id: string, args?: unknown): Promise<unknown> }} commands */
export function createAsk(commands) {
  /** @type {Pick} */
  const pick = async (title, items, free = false, placeholder = "") => {
    try {
      const picked = await commands.run("desk.palette.pick", {
        title,
        items,
        ...(free ? { free, placeholder } : {}),
      });
      return typeof picked === "string" && picked !== "" ? picked : undefined;
    } catch (error) {
      if (codeOf(error) === "cancelled") return undefined;
      throw new Error(t("ask.cannotAskThePaletteIsOff"));
    }
  };
  /**
   * Yes or no before something is done. Keeping things as they are is the first row, the one the
   * palette selects, so Enter alone never runs, drops or discards (C-02); the yes row says the
   * action (`act`, "Remove connection"), not "Yes" (DV-06).
   */
  const confirm = async (
    /** @type {string} */ title,
    /** @type {string[]} */ reasons,
    /** @type {string | undefined} */ act = undefined,
  ) => {
    const [first, ...rest] = reasons;
    const items = [
      { id: "no", label: t("ask.no") },
      { id: "yes", label: act ?? t("ask.yes"), ...(first ? { detail: first } : {}) },
      ...rest.map((reason, i) => ({ id: `why-${i}`, label: reason })),
    ];
    return (await pick(title, items)) === "yes";
  };
  return { pick, confirm };
}
