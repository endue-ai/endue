// The desk commands a terminal's events run (`endue.terminal.event-commands`, issue 319), as
// Emacs's ring-bell-function is what the bell calls: the bell, a program's notification (OSC 9,
// 777, 99), a long command finishing (OSC 133 / 633) and a program ending each run the command the
// person named for that event, with what happened as its args, whether or not anyone looks and
// whatever the notification settings say. A flood is held back as notices are (flood.js). A
// command outside the app's cmd:invoke grant is asked for once (perm.request); a refusal or a
// failure is said once on the status line. Each run is a cmd.invoked event on the core's bus, so
// another app hears the terminal's events by subscribing to those (ADR 0258). No DOM.
import { caught, failureCode } from "@endue-ai/ui";
import { createFlood } from "./flood.js";
import { codeOf } from "./spawn.js";

/**
 * @typedef {"bell" | "notification" | "command" | "exit"} Kind
 * @typedef {{
 *   commands: { run(id: string, args: Record<string, unknown>): Promise<unknown> },
 *   bridge: { call(method: string, params: object): Promise<any> },
 *   settings(): import("./shell.js").Settings, title(id: string): string,
 *   looking(id: string): boolean, now(): number, say(said: import("./types.js").Status): void,
 *   t: import("./words.js").Say,
 * }} Deps
 */

/** The events, as the setting names them. @type {readonly Kind[]} */
export const EVENTS = Object.freeze(["bell", "notification", "command", "exit"]);

/** @param {Deps} deps */
export function createHooks(deps) {
  const flood = createFlood(deps.now);
  /** Command id -> whether the person lets the app run it, asked once while the grant holds. */
  const asked = /** @type {Map<string, Promise<boolean>>} */ (new Map());
  /** What was said already, by the command, its event and the error's code. */
  const said = new Set();
  const sayOnce = (
    /** @type {string} */ command,
    /** @type {Kind} */ kind,
    /** @type {unknown} */ error,
  ) => {
    const key = [command, kind, failureCode(error)].join(" ");
    if (said.has(key)) return;
    said.add(key);
    const what = deps.t(`hook.what.${kind}`);
    deps.say(caught(error, deps.t("hook.failed", { command, what })));
  };

  const ask = (/** @type {string} */ command, /** @type {Kind} */ kind) => {
    const known = asked.get(command);
    if (known) return known;
    const permission = { permission: "cmd:invoke", ids: [command] };
    const answer = deps.bridge
      .call("perm.request", { permission, reason: deps.t(`hook.reason.${kind}`, { command }) })
      .then(
        (result) => result?.granted === true,
        () => false,
      );
    asked.set(command, answer);
    return answer;
  };

  const run = async (
    /** @type {string} */ command,
    /** @type {Kind} */ kind,
    /** @type {Record<string, unknown>} */ args,
  ) => {
    try {
      await deps.commands.run(command, args);
      return;
    } catch (error) {
      if (codeOf(error) !== "permission_denied" || !(await ask(command, kind))) throw error;
    }
    try {
      await deps.commands.run(command, args);
    } catch (error) {
      // A grant for once, or one taken back since: the next event asks again.
      if (codeOf(error) === "permission_denied") asked.delete(command);
      throw error;
    }
  };

  return {
    /**
     * An event of the terminal `id`: the command the setting names for it runs, with `details`
     * over what every event says (the tab, whether the person looks, a level), unless a flood
     * holds it back; the next run says how many were.
     */
    fire(
      /** @type {string} */ id,
      /** @type {Kind} */ kind,
      /** @type {Record<string, unknown>} */ details = {},
    ) {
      const command = deps.settings().eventCommands[kind];
      if (!command) return;
      const more = flood.admit(id);
      if (more === null) return;
      const args = {
        ...{ event: kind, session: id, tab: deps.title(id), looking: deps.looking(id) },
        ...{ level: "info", ...details, ...(more > 0 ? { held: more } : {}) },
      };
      run(command, kind, args).catch((error) => sayOnce(command, kind, error));
    },
    forget: (/** @type {string} */ id) => flood.forget(id),
  };
}
