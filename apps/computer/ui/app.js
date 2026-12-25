// endue.computer put together (ADR 0123): Eris's tools as the app's commands, each act naming
// the invocation it serves; Stop and Resume as commands; the Computer page. The scope of every call
// is the person's app list (the setting endue.computer.apps): empty is every app. The view is
// handed in, so the tests mount it on the SDK's test host without a DOM.
import { explain } from "./explain.js";
import { createInvocations, isAgent } from "./invocations.js";
import { createPage } from "./page.js";
import { createTools, PREFIX, TOOLS } from "./tools.js";

const STOP = `${PREFIX}stop`;
const RESUME = `${PREFIX}resume`;
/** The undo of fill (ADR 0830): the desk's undo stack runs it; an agent's call is its own act. */
const UNFILL = `${PREFIX}unfill`;
const TITLES = {
  look: "Computer: Look at the screen",
  find: "Computer: Find on the screen",
  click: "Computer: Click",
  type: "Computer: Type",
  fill: "Computer: Fill a field",
  keys: "Computer: Press keys",
  scroll: "Computer: Scroll",
  move: "Computer: Move the pointer",
  drag: "Computer: Drag",
  quit: "Computer: Quit an app",
  status: "Computer: Check permissions",
  open: "Computer: Open an app, a document or a web page",
  switch: "Computer: Switch to an app",
  apps: "Computer: Running apps",
  phone: "Computer: Use the iPhone",
  unfill: "Computer: Put a field's text back",
};

/**
 * @typedef {import("./page.js").View} View
 * @typedef {{ bridge: import("./page.js").Bridge,
 *   settings: import("./page.js").Settings & { onChange(listener: (setting: any) => void): () => void },
 *   messages: import("./page.js").Messages,
 *   commands: { on(name: string, handler: (args: unknown) => unknown): () => void,
 *     run(name: string, args?: unknown): Promise<unknown> } }} Context
 */

/**
 * @param {Context} ctx
 * @param {View} view
 * @param {import("./page.js").Presence} [presence] the page's window and document, which it watches
 */
export function createComputer(ctx, view, presence) {
  const { bridge, settings, commands } = ctx;
  /** @type {string[]} */
  let apps = [];
  const scopes = () => {
    const only = apps.length ? { apps } : {};
    return {
      see: { permission: "computer:see", ...only },
      control: { permission: "computer:control", ...only },
    };
  };
  const loaded = settings
    .get("apps")
    .then((value) => {
      apps = Array.isArray(value) ? value.filter((a) => typeof a === "string") : [];
    })
    .catch(() => {});
  settings.onChange((setting) => {
    if (setting.key === "apps") apps = Array.isArray(setting.value) ? setting.value : [];
  });

  const invocations = createInvocations(bridge, PREFIX);
  const run = createTools(bridge, scopes, {
    settings,
    t: (key, vars) => ctx.messages.t(key, vars),
    call: (command, args) => commands.run(command, args),
  });
  for (const id of [...TOOLS, UNFILL]) {
    const title = TITLES[/** @type {keyof typeof TITLES} */ (id.slice(PREFIX.length))];
    void bridge.call("cmd.register", { id, title }).catch(() => {});
    commands.on(id, async (args) => {
      const invocation = await invocations.take(id);
      const caller = invocation?.caller ?? "desk";
      // An agent's tools, and the person's own (the palette); another app is no deputy here.
      if (!isAgent(caller) && caller !== "desk") {
        throw new Error(
          `${caller} may not use the computer through ${id}; it asks for computer.* itself.`,
        );
      }
      await loaded;
      try {
        return await run(id, args, isAgent(caller) ? invocation : undefined);
      } catch (error) {
        throw new Error(explain(error));
      }
    });
  }

  const page = createPage(ctx, view, presence);
  for (const [id, title, act] of [
    [STOP, "Computer: Stop Eris using the computer", page.stop],
    [RESUME, "Computer: Let Eris use the computer again", page.resume],
  ]) {
    void bridge.call("cmd.register", { id, title }).catch(() => {});
    commands.on(/** @type {string} */ (id), (_args, from) => {
      // Anyone may stop Eris; only the person lets her use the computer again (ADR 0123).
      const asker = from?.onBehalfOf ?? from?.caller ?? "desk";
      if (id === RESUME && asker !== "desk")
        throw new Error(`Only the person lets Eris use the computer again; ${asker} may not.`);
      return /** @type {() => Promise<void>} */ (act)();
    });
  }
  return { page, ready: Promise.all([loaded, page.ready]) };
}
