// The app's commands (endue.terminal.*, from the palette, keys, Eris and agents; agent.js the
// ones only agents need) and the desk's buffer requests, answered on the sessions. A program `new`,
// `split`, `restart` or `run` starts for an agent's command names that invocation, so the core
// confines it to the agent's grants, and the session is the agent's (ADR 0693). No DOM.
import { agentOf, wireAgent } from "./agent.js";
import { DIRECTIONS, panesOf } from "./layout.js";
import { findTerminals } from "./palette.js";
import { basename, isShell } from "./shell.js";

/**
 * @typedef {import("@endue-ai/app-sdk").AppCommands} AppCommands
 * @typedef {ReturnType<typeof import("./sessions.js").createTerminals>} Terminals
 */

const strings = (/** @type {unknown} */ value) =>
  Array.isArray(value) && value.every((item) => typeof item === "string")
    ? /** @type {string[]} */ (value)
    : undefined;

/**
 * @param {AppCommands} commands
 * @param {Terminals} app
 * @param {() => unknown} [showFind]
 * @param {(id: string) => import("./agent.js").Scrollback | undefined} [scrollback]
 */
export function wireCommands(commands, app, showFind = () => {}, scrollback = () => undefined) {
  const sessionOf = (/** @type {unknown} */ args) => {
    const { session } = /** @type {{ session?: unknown }} */ (args ?? {});
    return typeof session === "string" && app.ids().includes(session) ? session : null;
  };
  /** The terminal a command is about: the one named, else the one on screen. */
  const current = (/** @type {unknown} */ args) => {
    const id = sessionOf(args) ?? app.shown();
    if (id === null) throw new Error("No terminal is open.");
    return id;
  };
  /** The tab `by` along from the one on screen, at its pane in use. */
  const step = (/** @type {number} */ by) => {
    const tabs = app.tabs();
    const shown = app.shown();
    if (tabs.length === 0 || shown === null) throw new Error("No terminal is open.");
    const at = tabs.findIndex((tab) => panesOf(tab.layout).includes(shown));
    const id = tabs[(at + by + tabs.length) % tabs.length]?.focused;
    if (id === undefined) return null;
    app.present(id);
    return id;
  };

  commands.on("endue.terminal.new", async (args, invocation) => {
    const { cwd } = /** @type {{ cwd?: unknown }} */ (args ?? {});
    if (
      cwd !== undefined &&
      (typeof cwd !== "string" ||
        cwd.includes("\0") ||
        !/^(\/|~(\/|$)|[A-Za-z]:\/|\$\{(app|workspace|home)\}(\/|$))[^\\]*$/u.test(cwd))
    ) {
      throw new Error(
        "The working directory must be an absolute or home-relative path with forward slashes.",
      );
    }
    const session = await app.open(undefined, cwd, undefined, agentOf(invocation));
    app.present(session.id);
    if (!session.procId) throw new Error(session.exit ?? "Could not start the terminal.");
    return session.id;
  });
  // Show and focus: the tab, and the window in front with the keys, from wherever it is (#160).
  // With `process`, the tab whose shell the desk started as that process (#869), or none.
  commands.on("endue.terminal.focus", async (args) => {
    const { process } = /** @type {{ process?: unknown }} */ (args ?? {});
    if (process !== undefined) {
      const held = app.sessions().find((s) => s.procId !== null && s.procId === process);
      if (!held) throw new Error(`No terminal holds the process ${String(process)}.`);
      app.present(held.id);
      return held.id;
    }
    const id = sessionOf(args) ?? app.shown() ?? (await app.open()).id;
    app.present(id);
    return id;
  });
  commands.on("endue.terminal.rename", (args) => {
    const { title } = /** @type {{ title?: unknown }} */ (args ?? {});
    if (typeof title !== "string") {
      throw new Error("Say the tab's new name as title; an empty one gives the program's back.");
    }
    const id = current(args);
    app.rename(id, title.slice(0, 200));
    return id;
  });
  const lifecycle =
    (/** @type {(id: string, force: boolean, by?: ReturnType<typeof agentOf>) => unknown} */ act) =>
    (
      /** @type {unknown} */ args,
      /** @type {import("@endue-ai/app-sdk").Invocation=} */ invocation,
    ) => {
      const { session, force } = /** @type {{ session?: unknown, force?: unknown }} */ (args ?? {});
      if (session !== undefined && (typeof session !== "string" || !app.ids().includes(session)))
        throw new Error(`No terminal ${String(session)}.`);
      return act(current(args), force === true, agentOf(invocation));
    };
  commands.on("endue.terminal.close", lifecycle(app.close));
  // Split panes (issue 315): a shell beside the pane named, else the one in use, in its folder.
  commands.on("endue.terminal.split", async (args, invocation) => {
    const { direction } = /** @type {{ direction?: unknown }} */ (args ?? {});
    if (direction !== "right" && direction !== "down") {
      throw new Error("Say which way to split: right or down.");
    }
    const session = await app.split(current(args), direction, agentOf(invocation));
    app.present(session.id);
    return session.id;
  });
  commands.on("endue.terminal.focus-pane", (args) => {
    const { direction } = /** @type {{ direction?: unknown }} */ (args ?? {});
    const way = DIRECTIONS.find((d) => d === direction);
    if (!way) throw new Error("Say which pane to go to: left, right, up or down.");
    return app.focusPane(way);
  });
  commands.on("endue.terminal.next", () => step(1));
  commands.on("endue.terminal.previous", () => step(-1));
  commands.on("endue.terminal.clear", (args) => app.clear(current(args)));
  commands.on("endue.terminal.interrupt", (args) => app.signal(current(args), "int"));
  commands.on("endue.terminal.restart", lifecycle(app.restart));

  // A program of its own, without a shell. A shell with arguments would run anything under the
  // shell's grant without the person hearing of it, so it is refused: run the program itself.
  commands.on("endue.terminal.run", async (args, invocation) => {
    const {
      command,
      args: rest,
      cwd,
      title,
    } = /** @type {{ command?: unknown, args?: unknown, cwd?: unknown, title?: unknown }} */ (
      args ?? {}
    );
    if (typeof command !== "string" || command === "" || /\s/u.test(command)) {
      throw new Error("Say which program to run: a name or a path, without arguments.");
    }
    const argv = strings(rest) ?? [];
    if (isShell(command) && argv.length > 0) {
      throw new Error(
        `${basename(command)} is a shell: run the program itself, so the person is asked about it.`,
      );
    }
    const program = {
      command,
      args: argv,
      cwd: typeof cwd === "string" && cwd !== "" ? cwd : app.settings().cwd,
      ...(typeof title === "string" && title !== "" ? { title } : {}),
    };
    // The run the person approved names its invocation (ADR 0590), and so does an agent's.
    const by = agentOf(invocation) ?? {};
    const invocationId = invocation?.approved ? invocation.invocationId : by.invocationId;
    const session = await app.open(program, undefined, undefined, { ...by, invocationId });
    if (!session.procId) throw new Error(session.exit ?? `Could not start ${command}.`);
    return { session: session.id, procId: session.procId };
  });

  wireAgent(commands, app, showFind, scrollback);
  // The palette's Terminals group: a pick runs endue.terminal.focus above.
  commands.on("endue.terminal.tabs", (args) => findTerminals(args, app));

  // The desk's click on one of the terminal's notifications (ADR 0113): the tab it came from.
  commands.on("desk.notify.open", (args) =>
    app.openNotice(/** @type {{ notificationId?: unknown } | undefined} */ (args)?.notificationId),
  );

  // The desk's buffer list: a switch shows the terminal, a close (already decided) forgets it.
  const bufferOf = (/** @type {unknown} */ args) =>
    /** @type {{ buffer?: unknown } | undefined} */ (args)?.buffer;
  commands.on("desk.buffers.show", (args) => {
    const id = app.byBuffer(bufferOf(args));
    if (id === undefined) return;
    app.show(id);
    app.focus(id);
  });
  commands.on("desk.buffers.closed", (args) => {
    const id = app.byBuffer(bufferOf(args));
    if (id !== undefined) app.remove(id);
  });
}
