// What agents read of the terminals and how they type into one (ADR 0088): the sessions, the text a
// session's program printed last (its kept tail, escape sequences taken out), and text typed into
// its program. Typing runs whatever the shell makes of it, so the manifest marks endue.terminal.send
// irreversible: an agent's call waits for the person's approval with the text shown (ADR 0078). An
// agent types only into a terminal it opened, whose program the core confined to its grants; the
// person's own shells are theirs (ADR 0693). No DOM.
import { decode } from "./output.js";

/**
 * @typedef {import("@endue-ai/app-sdk").AppCommands} AppCommands
 * @typedef {ReturnType<typeof import("./sessions.js").createTerminals>} Terminals
 * @typedef {import("./output.js").Chunk} Chunk
 * @typedef {import("./types.js").Session} Session
 * @typedef {import("@endue-ai/app-sdk").Invocation} Invocation
 * @typedef {{ isWrapped: boolean, translateToString(trimRight?: boolean): string }} ScrollbackLine
 * @typedef {{ length: number, getLine(index: number): ScrollbackLine | undefined }} Scrollback
 */

/** How much text endue.terminal.output answers unless asked for less. */
export const OUTPUT_CHARS = 4000;
/** The most one send types. */
const SEND_MAX = 4096;
const MATCH_LIMIT = 100;
const QUERY_LIMIT = 200;
const LINE_LIMIT = 512;

/** CSI and OSC sequences, and the other two-character escapes. */
// biome-ignore lint/suspicious/noControlCharactersInRegex: terminal output is made of them
const ESCAPES = /\x1b\[[0-?]*[ -/]*[@-~]|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)|\x1b[@-Z\\-_]/g;

/** A session's kept output as plain text: escapes out, each line as its last carriage return left it. */
export function plainText(/** @type {Chunk[]} */ chunks) {
  const decoder = new TextDecoder();
  const text = chunks
    .map((chunk) => {
      const piece = decode(chunk);
      return typeof piece === "string" ? piece : decoder.decode(piece, { stream: true });
    })
    .join("");
  return text
    .replace(ESCAPES, "")
    .split("\n")
    .map((line) => line.replace(/\r$/, "").split("\r").at(-1) ?? "")
    .join("\n");
}

/** The callers that act on their own: an agent, an MCP server, a routine (ADR 0590). */
const ACTORS = ["agent:", "mcp:", "routine:"];
/** Whether an agent, an MCP server or a routine made the call, or it was made on its behalf. */
const byAnActor = (/** @type {Invocation | undefined} */ invocation) =>
  [invocation?.caller, invocation?.onBehalfOf].some(
    (who) => !!who && ACTORS.some((prefix) => who.startsWith(prefix)),
  );

/**
 * The agent a program started for `invocation` runs for, as the core finds it (ADR 0692): the one
 * the call was made on behalf of, else the caller, when that is an agent. The core confines it to
 * that agent's grants; an MCP server's or a routine's call names nobody there, so none here.
 * @returns {{ invocationId: string, agent: string } | undefined}
 */
export const agentOf = (/** @type {Invocation | undefined} */ invocation) => {
  const who = invocation?.onBehalfOf ?? invocation?.caller;
  return invocation && who?.startsWith("agent:")
    ? { invocationId: invocation.invocationId, agent: who }
    : undefined;
};

/**
 * Which agent each session's program was started for (ADR 0693). `launch` starts it, for the
 * agent's invocation when there is one (named on the restart that leads to it); a launch for the
 * person (a restart, a reload) leaves it the person's. An agent's restart of a running program
 * waits, within its call, until the program ended and the next one started, at most `ms`.
 * @param {(session: Session, invocationId?: string) => Promise<void>} launch
 */
export function createOwners(launch, ms = 5000) {
  /** @type {WeakMap<Session, string>} */
  const owner = new WeakMap();
  /** @type {WeakMap<Session, { invocationId: string, agent: string }>} */
  const queued = new WeakMap();
  /** @type {WeakMap<Session, () => void>} */
  const waiting = new WeakMap();
  return {
    /** Start the session's program, for `invocationId` and `agent` or for what a restart named. */
    async launch(
      /** @type {Session} */ session,
      /** @type {string | undefined} */ invocationId = undefined,
      /** @type {string | undefined} */ agent = undefined,
    ) {
      const by = queued.get(session);
      queued.delete(session);
      owner.delete(session);
      await launch(session, invocationId ?? by?.invocationId);
      const who = agent ?? by?.agent;
      if (who && session.procId) owner.set(session, who);
    },
    /** The agent the session's program runs for; none for the person's. */
    of: (/** @type {Session} */ session) => owner.get(session),
    /** Restart through `go`, for `by` or for the person; an agent's waits for the new program. */
    async restart(
      /** @type {Session} */ session,
      /** @type {() => Promise<void>} */ go,
      /** @type {{ invocationId: string, agent: string } | undefined} */ by,
    ) {
      if (by) queued.set(session, by);
      else queued.delete(session);
      await go();
      if (!by || !session.relaunch) return;
      /** @type {ReturnType<typeof setTimeout> | undefined} */
      let timer;
      const started = await new Promise((done) => {
        waiting.set(session, () => done(true));
        timer = setTimeout(() => done(false), ms);
      });
      clearTimeout(timer);
      waiting.delete(session);
      if (started) return;
      session.relaunch = false;
      queued.delete(session);
      throw new Error(`${session.title} did not end, so it was not restarted.`);
    },
    /** The program a restart ended was started again. */
    relaunched: (/** @type {Session} */ session) => waiting.get(session)?.(),
  };
}

/** Join cells that wrap onto another row while keeping the first row number. @param {Scrollback} buffer */
export function* scrollbackLines(buffer) {
  let first = 0;
  let text = "";
  for (let at = 0; at < buffer.length; at++) {
    const line = buffer.getLine(at);
    const next = buffer.getLine(at + 1);
    text += line?.translateToString(!next?.isWrapped) ?? "";
    if (next?.isWrapped) continue;
    yield { line: first + 1, text };
    first = at + 1;
    text = "";
  }
}

/**
 * @param {AppCommands} commands
 * @param {Terminals} app
 * @param {() => unknown} showFind
 * @param {(id: string) => Scrollback | undefined} scrollback
 */
export function wireAgent(commands, app, showFind, scrollback) {
  /** The session named, else the one on screen. */
  const sessionOf = (/** @type {unknown} */ args) => {
    const { session } = /** @type {{ session?: unknown }} */ (args ?? {});
    const id = typeof session === "string" ? session : app.shown();
    const found = app.sessions().find((s) => s.id === id);
    if (!found) throw new Error(id === null ? "No terminal is open." : `No terminal ${id}.`);
    return found;
  };

  commands.on("endue.terminal.sessions", () =>
    app.sessions().map((s) => ({
      session: s.id,
      title: s.title,
      ...(s.program ? { command: s.program.command, args: s.program.args } : {}),
      cwd: s.cwd ?? s.program?.cwd ?? null,
      running: s.procId !== null,
      ...(s.procId !== null && s.pid ? { pid: s.pid } : {}),
      ...(s.exit ? { exit: s.exit } : {}),
      shown: s.id === app.shown(),
    })),
  );

  commands.on("endue.terminal.find", (args, invocation) => {
    const { text } = /** @type {{ text?: unknown }} */ (args ?? {});
    if (text === undefined && !invocation?.caller.startsWith("agent:")) return showFind();
    if (
      typeof text !== "string" ||
      !text.trim() ||
      text.length > QUERY_LIMIT ||
      /[\r\n]/u.test(text)
    )
      throw new Error(`Give search text on one line, at most ${QUERY_LIMIT} characters.`);
    const session = sessionOf(args);
    const buffer = scrollback(session.id);
    const lines = buffer
      ? scrollbackLines(buffer)
      : plainText(session.chunks)
          .split("\n")
          .map((line, at) => ({ line: at + 1, text: line }));
    const needle = new RegExp(text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "iu");
    const matches = [];
    for (const row of lines) {
      const match = needle.exec(row.text);
      if (!match) continue;
      if (matches.length === MATCH_LIMIT) return { session: session.id, matches, truncated: true };
      const left = Math.max(0, match.index - Math.floor((LINE_LIMIT - text.length) / 2));
      matches.push({
        line: row.line,
        column: match.index + 1,
        text: row.text.slice(left, left + LINE_LIMIT),
      });
    }
    return { session: session.id, matches, truncated: false };
  });

  commands.on("endue.terminal.output", (args) => {
    const session = sessionOf(args);
    const { chars } = /** @type {{ chars?: unknown }} */ (args ?? {});
    const limit = typeof chars === "number" && chars > 0 ? Math.floor(chars) : OUTPUT_CHARS;
    const text = plainText(session.chunks);
    return {
      session: session.id,
      text: text.slice(-limit),
      truncated: text.length > limit,
      running: session.procId !== null,
    };
  });

  commands.on("endue.terminal.send", (args, invocation) => {
    const session = sessionOf(args);
    const owner = app.ownerOf(session.id);
    if (byAnActor(invocation) && (!owner || owner !== agentOf(invocation)?.agent))
      throw new Error(
        `You did not open ${session.title}, or the person started it again as theirs, so you ` +
          "cannot type into it: open your own with endue.terminal.new and type there.",
      );
    const { text, enter } = /** @type {{ text?: unknown, enter?: unknown }} */ (args ?? {});
    if (typeof text !== "string" || text.length > SEND_MAX)
      throw new Error(`Say what to type: text, ${SEND_MAX} characters at most.`);
    if (session.procId === null) throw new Error(`${session.title} has no program running.`);
    app.input(session.id, enter === false ? text : `${text}\r`);
    return { session: session.id };
  });
}
