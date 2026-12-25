// Terminal lifecycle protection, shared by direct actions and desk buffer closure. A shell works
// while a program runs in it. Its prompt marks (OSC 133, 633) say when; a shell that sends none is
// taken to work from the Enter that sends a line, and that guess is checked against the desk's
// list of processes once the output is quiet: with nothing under the shell it is at its prompt
// again (running.js). Before, the guess held for ever and every close asked about a program.
import { shellMark } from "./osc.js";
import { PROCESSES, rowsOf, under } from "./running.js";
import { isShell } from "./shell.js";

/** @typedef {import("./types.js").Session} Session */
/** @typedef {import("@endue-ai/app-sdk").AppCommands} Commands */

/** How long the output is quiet before a guess is checked, in ms. */
export const QUIET_MS = 400;
/** How long until a guess that still holds is checked again, in ms: at first, and at most. */
export const AGAIN_MS = 5000;
export const AGAIN_MAX_MS = 60_000;

const runningWork = (/** @type {Session} */ session) =>
  !!session.procId && !!session.program && (!isShell(session.program.command) || session.working);

/** A question's words as they read now: what is asked, then Keep and End. */
/** @typedef {() => [words: string, keep: string, end: string]} Asked */

/**
 * @param {Commands} commands @param {() => void} changed @param {import("./words.js").Say} t
 * @param {{
 *   later?(ms: number, run: () => void): () => void,
 *   view?: { confirmEnd?(id: string, words: Asked): Promise<boolean> },
 *   present?(id: string): void,
 * }} [options] a timer, for tests; the view, whose question over a terminal's own pane answers
 *   true only for End (notes.js), and what brings a session to the person before it is asked there
 */
export function createSessionProtection(commands, changed, t, options = {}) {
  const later =
    options.later ??
    ((ms, run) => {
      const timer = setTimeout(run, ms);
      return () => clearTimeout(timer);
    });
  /**
   * The sessions whose work is a guess from an Enter, and the look each one waits for: `quiet`
   * comes once the output has paused, and more output puts it off; one that found a program comes
   * again after a while whatever is printed, so a program that prints is not looked up at every
   * pause, and each time after twice as long, up to a minute: the desk reads its processes with
   * `ps` (ADR 0464), and a program that runs for hours is not worth one every five seconds. A
   * close asks afresh whatever the wait. `null` while a look is under way.
   */
  /** @type {WeakMap<Session, { cancel(): void, quiet: boolean, ms: number } | null>} */
  const guessed = new WeakMap();
  /** The sessions whose shell sends prompt marks: those are believed, and nothing is guessed. */
  /** @type {WeakSet<Session>} */
  const marked = new WeakSet();
  /** What ran under each shell when it was last looked at, nearest first. */
  /** @type {WeakMap<Session, string[]>} */
  const found = new WeakMap();
  /** What the desk was last told of each session's buffer: whether it works, and what at. */
  /** @type {WeakMap<Session, { modified: boolean, work: string }>} */
  const sent = new WeakMap();
  /** @type {WeakSet<Session>} */
  const reviewing = new WeakSet();
  /** @type {WeakMap<Session, number>} */
  const generation = new WeakMap();

  /**
   * The program a session's work is, by name, where it is known: what was found under its shell,
   * or the program a tab of its own runs. The desk says it when the window goes into the drawer.
   */
  const workOf = (/** @type {Session} */ session) => {
    if (!runningWork(session) || !session.program) return "";
    if (isShell(session.program.command)) return found.get(session)?.[0] ?? "";
    return session.program.command.split(/[\\/]/u).at(-1) ?? "";
  };

  const sync = (/** @type {Session} */ session, refresh = false) => {
    if (!session.buffer) return;
    const told = { modified: runningWork(session), work: workOf(session) };
    const before = sent.get(session) ?? { modified: false, work: "" };
    if (!refresh && before.modified === told.modified && before.work === told.work) return;
    sent.set(session, told);
    // A name is said where there is one, and taken back where one was said before.
    const named = told.work !== "" || before.work !== "" ? { work: told.work } : {};
    void commands
      .run("desk.buffers.update", { id: session.buffer, modified: told.modified, ...named })
      .catch(() => {
        if (sent.get(session) === told) sent.delete(session);
      });
  };

  /**
   * A session that came back, after a reload or once its window opened again: the desk is told of
   * its work under the buffer it had. A desk that let that buffer go with the closed window is
   * asked for a new one (`open`): without it the session was in no buffer list, and the program
   * it runs was nobody's to ask about or to put away.
   */
  const rejoin = async (
    /** @type {Session} */ session,
    /** @type {(session: Session) => Promise<void>} */ open,
  ) => {
    const id = session.buffer;
    const held =
      !!id &&
      (await commands.run("desk.buffers.update", { id }).then(
        () => true,
        () => false,
      ));
    if (held) sync(session, true);
    else await open(session);
  };

  const working = (/** @type {Session} */ session, /** @type {boolean} */ value) => {
    if (session.working === value) return;
    session.working = value;
    generation.set(session, (generation.get(session) ?? 0) + 1);
    sync(session);
    changed();
  };

  /** Stop guessing about `session`: a mark, an exit or a new program says how it stands. */
  const settled = (/** @type {Session} */ session) => {
    guessed.get(session)?.cancel();
    guessed.delete(session);
  };

  /**
   * What runs under the session's shell now, by name; undefined where the desk cannot say (no
   * process id, no list). A shell is asked about, never a program started in a tab of its own.
   */
  const running = async (/** @type {Session} */ session) => {
    if (!session.pid || !session.program || !isShell(session.program.command)) return undefined;
    const rows = rowsOf(await commands.run(PROCESSES).catch(() => undefined));
    return rows && under(rows, session.pid);
  };

  /** Check the guess in `ms`: once the output has been quiet that long, or (`again`) come what may. */
  const look = (/** @type {Session} */ session, ms = QUIET_MS) => {
    if (!guessed.has(session)) return;
    guessed.get(session)?.cancel();
    const wait = { cancel: () => {}, quiet: ms === QUIET_MS, ms };
    guessed.set(session, wait);
    // Only the look that still waits runs: one put off or overtaken does nothing.
    wait.cancel = later(ms, () => {
      if (guessed.get(session) === wait) void check(session, wait);
    });
  };

  /** The guess against the desk's processes: nothing under the shell, and it works no more. */
  const check = async (
    /** @type {Session} */ session,
    /** @type {{ quiet: boolean, ms: number }} */ waited,
  ) => {
    if (!guessed.has(session)) return;
    guessed.set(session, null);
    const procId = session.procId;
    const names = await running(session);
    // Answered late: the program ended, a mark came, or another line was sent meanwhile.
    if (!guessed.has(session) || guessed.get(session) !== null || session.procId !== procId) return;
    if (names === undefined) return settled(session);
    found.set(session, names);
    if (names.length > 0) {
      sync(session);
      return look(session, waited.quiet ? AGAIN_MS : Math.min(waited.ms * 2, AGAIN_MAX_MS));
    }
    settled(session);
    working(session, false);
  };

  const input = (/** @type {Session} */ session, /** @type {import("./pipe.js").Input} */ data) => {
    if (!/[\r\n]/u.test(typeof data === "string" ? data : data.binary)) return;
    working(session, true);
    if (marked.has(session)) return;
    if (!guessed.has(session)) guessed.set(session, null);
    look(session);
  };

  /** The program printed: a guess waits until it is quiet. */
  const output = (/** @type {Session} */ session) => {
    if (guessed.get(session)?.quiet) look(session);
  };

  const osc = (
    /** @type {Session} */ session,
    /** @type {number} */ code,
    /** @type {string} */ data,
  ) => {
    if (code !== 133 && code !== 633) return;
    const mark = shellMark(data)?.mark;
    if (!mark) return;
    // A shell that marks its prompt is believed from here on.
    marked.add(session);
    settled(session);
    if (mark === "C") working(session, true);
    if (mark === "A" || mark === "D") working(session, false);
  };

  const reset = (/** @type {Session} */ session) => {
    settled(session);
    marked.delete(session);
    found.delete(session);
    session.working = false;
    sync(session);
  };

  /**
   * Whether the session has work a close or a restart would end, looked up afresh where it is a
   * guess: the person's press is answered by how the shell stands now.
   */
  const works = async (/** @type {Session} */ session) => {
    if (!runningWork(session)) return false;
    if (!guessed.has(session)) return true;
    const names = await running(session);
    if (names === undefined) return runningWork(session);
    found.set(session, names);
    if (names.length > 0) {
      sync(session);
      return true;
    }
    settled(session);
    working(session, false);
    return false;
  };

  /** The question in the desk's talk line (desk.palette.pick): true only for End. */
  const picked = async (/** @type {[string, string, string]} */ [title, keep, end]) =>
    (await commands
      .run("desk.palette.pick", {
        title,
        items: [
          { id: "cancel", label: keep },
          { id: "end", label: end },
        ],
      })
      .catch(() => undefined)) === "end";

  /**
   * A command with force false must refuse a live operation. Direct controls and explicit
   * force ask once. The answer applies only to the process that was shown.
   * @param {Session} session
   * @param {"close" | "restart"} verb
   * @param {boolean | undefined} force
   * @param {() => boolean} present
   * @param {unknown} [by] the agent whose call this is; the person's own press when absent
   */
  const review = async (session, verb, force, present, by) => {
    if (force === false)
      throw new Error(
        `${session.title} has a running program. Set force: true to ask before ending it.`,
      );
    if (reviewing.has(session)) return false;
    const procId = session.procId;
    const work = generation.get(session);
    reviewing.add(session);
    try {
      // What runs is named where the desk told it, and the answer in front keeps it running: an
      // Enter meant for the terminal never ends a program.
      const program = found.get(session)?.[0];
      /** @type {Asked} */
      const words = () => [
        program
          ? t(`protect.${verb}.named`, { title: session.title, program })
          : t(`protect.${verb}.title`, { title: session.title }),
        t("protect.keep"),
        t(`protect.${verb}.end`),
      ];
      // The person is asked where they work, over the terminal's pane. An agent's call is of what
      // is said in the desk's talk line, and is asked about there, as is a terminal with no pane.
      const view = by === undefined ? options.view : undefined;
      if (view?.confirmEnd) options.present?.(session.id);
      const end = await (view?.confirmEnd?.(session.id, words) ?? picked(words()));
      return end && present() && session.procId === procId && generation.get(session) === work;
    } finally {
      reviewing.delete(session);
    }
  };

  /**
   * @param {{
   *   sessions: Map<string, Session>, remove(id: string): unknown,
   *   signal(id: string, signal: "term"): Promise<boolean>, launch(session: Session): Promise<void>,
   *   line(id: string, text: string): void,
   * }} deps
   */
  const lifecycle = ({ sessions, remove, signal, launch, line }) => {
    const close = async (
      /** @type {string} */ id,
      /** @type {boolean | undefined} */ force = undefined,
      /** @type {unknown} */ by = undefined,
    ) => {
      const session = sessions.get(id);
      if (
        !session ||
        ((await works(session)) &&
          !(await review(session, "close", force, () => sessions.get(id) === session, by)))
      )
        return;
      remove(id);
      if (session.buffer)
        void commands.run("desk.buffers.close", { id: session.buffer }).catch(() => {});
    };

    const restart = async (
      /** @type {string} */ id,
      /** @type {boolean | undefined} */ force = undefined,
      /** @type {unknown} */ by = undefined,
    ) => {
      const session = sessions.get(id);
      if (!session) throw new Error(`No terminal ${id}.`);
      if (
        (await works(session)) &&
        !(await review(session, "restart", force, () => sessions.get(id) === session, by))
      )
        return;
      if (session.procId) {
        session.relaunch = true;
        if (!(await signal(id, "term"))) session.relaunch = false;
        return;
      }
      const title = session.title;
      const was = session.ended ?? session.exit;
      line(id, was ? t("exit.restartingAfter", { was, title }) : t("exit.restarting", { title }));
      await launch(session);
    };
    return { close, restart };
  };

  return { sync, rejoin, input, output, osc, reset, lifecycle };
}
