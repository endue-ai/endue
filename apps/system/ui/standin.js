// What the system offers no way for, done by one of the person's shortcuts (ADR 0900). On the
// Shortcuts page the person says which control a shortcut stands in for and what it does to it. It
// runs for whoever asked, in the tier the person gave it, so one that asks first waits for their yes
// whatever this app may run. With none, the answer is the pane to offer and, on a computer that has
// shortcuts, the command that opens the page where one is linked.
import { agentName, fromAgent } from "./system.js";

const LIST = "desk.shortcuts.list";
/** Opens the page where the person links a shortcut to a control. */
export const LINK = "endue.shortcuts.open";

/** The controls a shortcut may stand in for, each with the pane that has it. */
export const PANES = /** @type {const} */ ({
  "night-shift": "displays",
  "true-tone": "displays",
  "keyboard-backlight": "keyboard",
  "low-power": "battery",
  bluetooth: "bluetooth",
  focus: "focus",
});

/**
 * @typedef {keyof typeof PANES} Control
 * @typedef {import("./system.js").Bridge} Bridge
 * @typedef {import("./system.js").From} From
 * @typedef {import("./system.js").T} T
 * @typedef {{ name: string, command?: string, control?: string, does?: string }} Shortcut
 * @typedef {{ run(name: string, args?: Record<string, unknown>,
 *   options?: { onBehalfOf?: string }): Promise<any> }} Commands
 */

/**
 * The shortcut that does `input` (`on`, `off` or a level) to `control`: one that only does that
 * before one that is told in its input. A level with neither is at least on.
 * @param {Shortcut[]} chosen
 * @param {Control} control
 * @param {string} input
 */
function fitting(chosen, control, input) {
  const mine = chosen.filter((shortcut) => shortcut.control === control && shortcut.command);
  const doing = (/** @type {string} */ does) => mine.find((shortcut) => shortcut.does === does);
  const only = input === "0" ? "off" : input;
  return doing(only) ?? doing("input") ?? (/^[1-9]/.test(input) ? doing("on") : undefined);
}

/**
 * @param {Commands} commands
 * @param {Bridge} bridge
 * @param {T} t
 */
export function createStandIns(commands, bridge, t) {
  /**
   * Have `control` done by the person's shortcut for it: which one ran and what it printed. What it
   * changed is not known here. Without one, the pane to offer.
   * @param {Control} control
   * @param {boolean | number} to  on or off, or a level
   * @param {From} [from]
   */
  return async function standIn(control, to, from) {
    const pane = PANES[control];
    const input = typeof to === "boolean" ? (to ? "on" : "off") : String(to);
    /** @type {Shortcut[]} */
    let chosen;
    try {
      chosen = (await commands.run(LIST, { chosen: true }))?.shortcuts ?? [];
    } catch {
      // This computer has no shortcuts to link.
      return { unsupported: true, pane };
    }
    const shortcut = fitting(chosen, control, input);
    if (!shortcut?.command) return { unsupported: true, pane, link: LINK };
    const args = shortcut.does === "input" ? { input } : {};
    const onBehalfOf = from?.onBehalfOf ?? from?.caller;
    const done = await commands.run(
      shortcut.command,
      args,
      onBehalfOf === undefined ? {} : { onBehalfOf },
    );
    if (fromAgent(from)) {
      await bridge
        .call("ui.notify", {
          title: t("notice.shortcut", { agent: agentName(from), name: shortcut.name }),
          level: "success",
          scope: { permission: "ui:notify" },
        })
        .catch(() => {});
    }
    const output = typeof done?.output === "string" ? { output: done.output } : {};
    return { ran: shortcut.name, does: shortcut.does, ...output };
  };
}
