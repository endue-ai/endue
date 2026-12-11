// endue.system put together (ADR 0470): its commands, each answered by createSystem, and the page,
// whose controls run the same functions as the person. The view is handed in, so the tests mount the
// app on the SDK's test host without a DOM.
import { ACTS, CHANGES, createSystem, explain, PREFIX } from "./system.js";

/**
 * @typedef {import("./system.js").State} State
 * @typedef {import("./system.js").From} From
 * @typedef {{ show(state: State): void, status(text: string): void }} View
 * @typedef {{ bridge: import("./system.js").Bridge,
 *   messages: { t: import("./system.js").T },
 *   commands: { on(name: string, handler: (args: unknown, from?: From) => unknown): () => void } }} Context
 */

/** The titles the registry shows before the catalogs load. */
const TITLES = /** @type {Record<string, string>} */ ({
  state: "System: Read the computer's state",
  volume: "System: Set the volume",
  mute: "System: Mute or unmute",
  appearance: "System: Set light or dark mode",
  restore: "System: Put the sound or appearance back",
  "sleep-display": "System: Turn the displays off",
  lock: "System: Lock the screen",
  sleep: "System: Put the computer to sleep",
  screenshot: "System: Take a screenshot",
  restart: "System: Restart the computer",
  "shut-down": "System: Shut the computer down",
  "log-out": "System: Log out",
});

/**
 * @param {Context} ctx
 * @param {View} view
 */
export function createApp(ctx, view) {
  const { bridge, commands } = ctx;
  const system = createSystem(bridge, ctx.messages.t, view.show);
  /** @type {Record<string, (args: unknown, from?: From) => Promise<unknown>>} */
  const handlers = {
    state: () => system.state(),
    volume: system.volume,
    mute: system.mute,
    appearance: system.appearance,
    restore: system.restore,
  };
  for (const act of ACTS) handlers[act] = (args, from) => system.act(act, args, from);
  for (const [name, run] of Object.entries(handlers)) {
    const id = `${PREFIX}${name}`;
    void bridge.call("cmd.register", { id, title: TITLES[name] ?? id }).catch(() => {});
    commands.on(id, async (args, from) => {
      try {
        return await run(args, from);
      } catch (error) {
        throw new Error(explain(error));
      }
    });
  }

  /** The page's own controls: the person, by name, with no invocation. */
  const page = {
    /** @param {string} name @param {unknown} [args] */
    async run(name, args = {}) {
      try {
        await handlers[name]?.(args);
        if (!CHANGES.includes(name)) view.status("");
      } catch (error) {
        view.status(explain(error));
      }
    },
  };
  const ready = system.state().catch((/** @type {unknown} */ error) => {
    view.status(explain(error));
  });
  return { system, page, ready };
}
