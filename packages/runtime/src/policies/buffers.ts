/**
 * desk.buffers (buffer.el, ibuffer): the buffer list and its commands. Switching shows a buffer's
 * surface; closing one with unsaved changes asks first, and so do closing the window that shows it
 * and quitting the desk (the list's guard); after a close the previous buffer in sight shows.
 * Apps open, rename and mark their own buffers with desk.buffers.open and desk.buffers.update. The
 * ring that switching, next, previous and Mod+W walk holds what shows something: an app's own
 * surface is one of its stops only while the app holds no buffer of its own (#162). An app with
 * several windows (ADR 0212) is all of this per window: each buffer names the window that shows it.
 */
import { WORKSPACE_TOOLS } from "../agent-specs";
import {
  type Buffer,
  Buffers,
  type Going,
  type Leaving,
  programOf,
  runsProgram,
  windowOf,
} from "../buffers";
import { type AgentSpec, CommandError } from "../commands";
import { appOf } from "../instances";
import { type DeskContext, disposer, type Installed } from "./context";
import { type PolicyKey, policyWords } from "./words";

export interface BuffersPolicy extends Installed {
  buffers: Buffers;
  /** An app's surface (one of its windows, by key) opened on the grid: it becomes a buffer. */
  surfaceOpened(key: string, title: string): void;
  surfaceClosed(key: string): void;
  /** The focus moved to an app's surface (by its window's key): its current buffer is in use. */
  focused(key: string | null): void;
  /** Show a buffer: its surface, and the buffer inside it when the app holds several. */
  show(id: string): Promise<void>;
}

/** What desk.buffers tells the policies that follow its buffers (desk.files). */
export interface BufferEvents {
  /**
   * Hear every buffer that closes: after its app heard desk.buffers.closed, before the next
   * buffer shows, and each one that goes with its app's surface.
   */
  onClosed(listener: (buffer: Buffer) => void): () => void;
}

export interface BuffersActions {
  focus(app: string): void;
  /**
   * Whether an app's surface (or a host's view) is in sight: a close shows the buffer used before
   * it only from those, so one in the drawer or on another desktop stays where the person put it
   * (issue 163, finding 6). Every one is, without it.
   */
  inSight?(app: string): boolean;
}

/** What the person picks about a buffer with unsaved changes as it closes, or as the desk quits. */
const CHOICES: Record<Leaving, Array<[id: string, label: PolicyKey]>> = {
  close: [
    ["save", "buffersSaveClose"],
    ["discard", "buffersDiscardClose"],
    ["cancel", "buffersKeep"],
  ],
  quit: [
    ["save", "buffersSaveQuit"],
    ["discard", "buffersDiscardQuit"],
    ["cancel", "buffersStay"],
  ],
};
/**
 * The same about a terminal session whose program still runs: there is nothing to save. The answer
 * in front keeps it running, so an Enter meant for something else never ends a program.
 */
const PROGRAM: typeof CHOICES = {
  close: [
    ["cancel", "buffersKeep"],
    ["discard", "buffersEndClose"],
  ],
  quit: [
    ["cancel", "buffersStay"],
    ["discard", "buffersEndQuit"],
  ],
};

/** The terminal's command that closes its session in use, asking over its pane when a program runs. */
const TERMINAL_CLOSE = "endue.terminal.close";

/** A program's name as a buffer keeps it: one line, without what could not be read, and not overlong. */
function workName(name: string): string {
  // biome-ignore lint/suspicious/noControlCharactersInRegex: control characters are what is taken out
  const line = name.replace(/[\u0000-\u001f\u007f]+/gu, " ").trim();
  return [...line].slice(0, 80).join("");
}

export function installBuffers(
  ctx: DeskContext,
  actions: BuffersActions,
): BuffersPolicy & BufferEvents & { confirmAppClose(app: string): Promise<boolean> } {
  const { hub, surfaces } = ctx;
  const { commands, settings } = hub;
  const say = policyWords(ctx);
  const buffers = new Buffers();
  const offs = disposer();
  let opened = 0;
  const closedListeners = new Set<(buffer: Buffer) => void>();
  const closed = (buffer: Buffer) => {
    for (const listener of [...closedListeners]) listener(buffer);
  };

  const surfaceId = (key: string) => `surface:${key}`;
  const inSight = (buffer: Buffer) => actions.inSight?.(windowOf(buffer)) ?? true;

  /** A window's own buffers, most recently used first: what its app opened, not its surface. */
  const own = (key: string) => buffers.ofWindow(key).filter((b) => !b.surface);
  /** What a buffer shows: an app's surface, while it holds buffers, shows one of them. */
  const shown = (buffer: Buffer | undefined) =>
    buffer?.surface ? (own(windowOf(buffer))[0] ?? buffer) : buffer;
  /** Whether the ring stops at a buffer: every one but a surface beside its app's own. */
  const inRing = (buffer: Buffer) => shown(buffer)?.id === buffer.id;
  /** The buffer in use: the most recent, as it shows. */
  const inUse = () => shown(buffers.current());
  /** The stop `by` places from the buffer in use, in the list's stable order, wrapping round. */
  const step = (by: number) => {
    let at = inUse()?.id;
    for (let tries = buffers.list().length; tries > 0; tries -= 1) {
      const next = buffers.step(at, by);
      if (!next || inRing(next)) return next;
      at = next.id;
    }
    return undefined;
  };

  const show = async (named: string) => {
    const buffer = shown(buffers.get(named));
    if (!buffer) throw new CommandError("failed", `no buffer ${named}`);
    const { id } = buffer;
    const window = windowOf(buffer);
    surfaces.show(window, true);
    actions.focus(window);
    buffers.touch(id);
    if (!buffer.surface) {
      await ctx.request(window, "desk.buffers.show", { buffer: id, path: buffer.path });
    }
  };

  const pick = async (
    title: string,
    items: Array<{ id: string; label: string; detail?: string }>,
  ) => {
    if (!commands.has("desk.palette.pick")) return undefined;
    return (await commands.run("desk.palette.pick", { title, items }).catch(() => undefined)) as
      | string
      | undefined;
  };

  /**
   * Ask about each buffer going that has unsaved changes, one at a time and each shown first: save
   * it, let it go, or keep them all (false). A desk that cannot ask (no palette) keeps them when
   * they close and lets them go when it quits, so that it can always quit.
   */
  const ask = async (
    { buffers: going, leaving, asking, programs }: Going,
    force = false,
  ): Promise<boolean> => {
    const askFiles = force || settings.get("desk.buffers.confirm-unsaved", true);
    for (const { id } of going) {
      const buffer = buffers.get(id);
      if (!buffer?.modified) continue;
      const terminal = programOf(buffer);
      // The person already said the programs end (a window in the drawer, ended from its notice).
      if (terminal && programs === "end") continue;
      if (!terminal && !askFiles) continue;
      if (!commands.has("desk.palette.pick")) {
        if (leaving === "quit" && !terminal) continue;
        return false;
      }
      asking();
      if (inUse()?.id !== id) await show(id).catch(() => {});
      const choice = await pick(
        terminal
          ? say(buffer.work ? "buffersProgramNamed" : "buffersProgram", {
              name: buffer.name,
              program: buffer.work ?? "",
            })
          : say("buffersUnsaved", { name: buffer.name }),
        (terminal ? PROGRAM : CHOICES)[leaving].map(([id, label]) => ({ id, label: say(label) })),
      );
      if (terminal && choice !== "discard") return false;
      if (choice === undefined || choice === "cancel") return false;
      if (choice === "save") await commands.run("desk.files.save", { buffer: id });
    }
    return true;
  };
  offs.add(buffers.guard(ask));

  /** Close a buffer, asking first when it has unsaved changes and the person closes it. */
  const close = async (buffer: Buffer, asks: boolean, force = false): Promise<boolean> => {
    // A terminal's session with a program running is the terminal's to ask about, over its own
    // pane (ADR 1005): the talk line is for what the person and Eris say. An agent's close is of
    // what is said there, and is asked about there as before.
    if (asks && !force && runsProgram(buffer) && commands.has(TERMINAL_CLOSE)) {
      if (inUse()?.id !== buffer.id) await show(buffer.id).catch(() => {});
      void commands.run(TERMINAL_CLOSE, { force: true }).catch(() => {});
      return false;
    }
    // An app's own surface takes the other buffers its window shows with it.
    const window = windowOf(buffer);
    const going = buffer.surface ? buffers.ofWindow(window) : [buffer];
    if (asks && !(await ask({ buffers: going, leaving: "close", asking: () => {} }, force)))
      return false;
    buffers.remove(buffer.id);
    if (buffer.surface) ctx.unmount(window);
    else await ctx.request(window, "desk.buffers.closed", { buffer: buffer.id }).catch(() => {});
    closed(buffer);
    const next = shown(buffers.list().find(inSight));
    if (next && settings.get("desk.buffers.after-close", "previous") === "previous") {
      await show(next.id).catch(() => {});
    }
    return true;
  };

  const label = (buffer: Buffer) => `${buffer.modified ? "● " : ""}${buffer.name}`;
  const define = (
    id: string,
    title: PolicyKey,
    run: (args: unknown, caller: string | undefined) => unknown,
    keywords: string[] = [],
    agent?: AgentSpec,
  ) =>
    offs.add(
      commands.define(id, {
        title: () => say(title),
        keywords: ["buffers", ...keywords],
        owner: "desk.buffers",
        run: (args, from) => run(args, from.caller),
        ...(agent ? { agent } : {}),
      }),
    );
  const idOf = (args: unknown) => (args as { id?: string; buffer?: string } | undefined)?.id;

  define("desk.buffers.list", "buffersList", () => buffers.list(), ["ibuffer"], {
    description:
      "What is open on the desk, most recently used first: each buffer's id, name, app, file path, and whether it has unsaved changes.",
    readOnly: true,
  });
  define(
    "desk.buffers.switch",
    "buffersSwitch",
    async (args, caller) => {
      if (caller?.startsWith("agent:") && !idOf(args))
        throw new CommandError("failed", "Give a buffer ID from desk.buffers.list");
      const id =
        idOf(args) ??
        (await pick(
          say("buffersSwitch"),
          buffers
            .list()
            .filter(inRing)
            .map((b) => ({ id: b.id, label: label(b), detail: b.path ?? b.app })),
        ));
      if (!id) return null;
      await show(id);
      return shown(buffers.get(id))?.id ?? id;
    },
    ["switch-to-buffer"],
    WORKSPACE_TOOLS.bufferSwitch,
  );
  for (const [id, title, by] of [
    ["desk.buffers.next", "buffersNext", 1],
    ["desk.buffers.previous", "buffersPrevious", -1],
  ] as const) {
    define(id, title, async () => {
      const next = step(by);
      if (next) await show(next.id);
      return next?.id ?? null;
    });
  }
  define(
    "desk.buffers.close",
    "buffersClose",
    async (args, caller) => {
      const named = idOf(args);
      const agent = caller?.startsWith("agent:") === true;
      if (agent && !named)
        throw new CommandError("failed", "Give a buffer ID from desk.buffers.list");
      // Mod+W closes what shows; an app's surface named by its id goes with the app's buffers.
      const buffer = named === undefined ? inUse() : buffers.get(named);
      if (!buffer) return false;
      if (!agent && caller !== undefined && caller !== buffer.app && caller !== "desk.palette")
        throw new CommandError("failed", `${caller} may not close ${buffer.app}'s buffers`);
      // An app closing its own buffer has already decided; the person is asked.
      return close(buffer, caller !== buffer.app, agent);
    },
    ["kill-buffer"],
    WORKSPACE_TOOLS.bufferClose,
  );
  define("desk.buffers.open", "buffersOpen", (args, caller) => {
    const { name, path } = (args ?? {}) as { name?: string; path?: string };
    if (!caller) throw new CommandError("failed", "apps open their own buffers");
    if (typeof name !== "string" || name === "") throw new CommandError("failed", "say its name");
    // Every window calls as its app: the buffer is the window's in use, which just called.
    const window = ctx.inUse?.(caller) ?? caller;
    const buffer = buffers.add({
      id: `${caller}:${++opened}`,
      name,
      app: caller,
      ...(window === caller ? {} : { instance: window }),
      modified: false,
      surface: false,
      ...(path ? { path } : {}),
    });
    buffers.touch(buffer.id);
    return buffer.id;
  });
  define("desk.buffers.update", "buffersUpdate", (args, caller) => {
    const { id, name, modified, work } = (args ?? {}) as {
      id?: string;
      name?: string;
      modified?: boolean;
      work?: unknown;
    };
    const buffer = buffers.get(id ?? "");
    if (!buffer || (caller !== undefined && caller !== buffer.app))
      throw new CommandError("failed", `no buffer ${id} of ${caller}`);
    return buffers.update(buffer.id, {
      ...(name !== undefined ? { name } : {}),
      ...(modified !== undefined ? { modified } : {}),
      // What works in it, by name (a terminal's program): one line of it, and none for no name.
      ...(typeof work === "string" ? { work: workName(work) } : {}),
    });
  });

  return {
    buffers,
    surfaceOpened: (key, title) => {
      const app = appOf(key);
      if (!buffers.get(surfaceId(key)))
        buffers.add({
          id: surfaceId(key),
          name: title,
          app,
          ...(key === app ? {} : { instance: key }),
          modified: false,
          surface: true,
        });
    },
    surfaceClosed: (key) => {
      const gone = buffers.ofWindow(key);
      for (const buffer of gone) buffers.remove(buffer.id);
      for (const buffer of gone) closed(buffer);
    },
    focused: (key) => {
      if (key === null) return;
      const mine = shown(buffers.ofWindow(key)[0]);
      if (mine) buffers.touch(mine.id);
    },
    show,
    confirmAppClose: (app) =>
      ask({ buffers: buffers.ofApp(app), leaving: "close", asking: () => {} }, true),
    onClosed: (listener) => {
      closedListeners.add(listener);
      return () => closedListeners.delete(listener);
    },
    dispose: offs.dispose,
  };
}
