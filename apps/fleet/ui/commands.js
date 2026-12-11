// Fleet's commands (ADR 0542). desk.fleet.open shows the board and desk.fleet.attention answers the
// count, both offered to agents; the rest are the person's and act on the run their args name, else
// on the card in focus: Open, Review and Deny (through Permissions, which approves nothing for
// them), Stop, Dismiss, Remind me at the reset, what the run holds (ADR 0544), the next and
// previous card and the type shown.
import { LOCAL, OBSERVED, personOnly, runOf, sourceOf } from "./runs.js";

const TYPES = new Set(["attention", "kanban", "list", "timeline"]);

/**
 * @typedef {import("@endue-ai/bridge").UniversalEntry} Entry
 * @typedef {import("./count.js").Attention} Attention
 * @typedef {Record<string, unknown> | undefined} Args
 * @typedef {{ caller?: string, onBehalfOf?: string } | undefined} From
 * @typedef {{
 *   entries(): Entry[], focused(): Entry | null, move(step: 1 | -1): void, type(type: string): void,
 *   show(type?: string): void, detail(run: Entry): void, seen(id: string): Promise<void>,
 *   attention(): Attention, remind(run: Entry): Promise<void>,
 * }} Board
 * @typedef {{ on(id: string, handler: (args: Args, from: From) => unknown): unknown,
 *   run(id: string, args?: Record<string, unknown>): Promise<unknown> }} Commands
 */

/**
 * @param {Commands} commands
 * @param {Board} board
 */
export function wireCommands(commands, board) {
  /** @param {string} id @param {(run: Entry) => unknown} act */
  const onRun = (id, act) =>
    commands.on(id, async (args, from) => {
      personOnly(from);
      return act(runOf(board, args));
    });
  const approval = (/** @type {Entry} */ run) => {
    if (typeof run.approval !== "string") throw new Error("This run waits for no approval");
    return run.approval;
  };

  commands.on("desk.fleet.open", (args) => {
    const type = typeof args?.type === "string" && TYPES.has(args.type) ? args.type : undefined;
    board.show(type);
    return { shown: true };
  });
  commands.on("desk.fleet.attention", () => board.attention());
  onRun("desk.fleet.open-run", async (run) => {
    await board.seen(String(run.id));
    const open = /** @type {{ process?: string } | undefined} */ (run.open);
    if (open?.process) {
      await commands.run("endue.terminal.focus", { process: open.process });
      return { opened: "terminal" };
    }
    if (sourceOf(run) === LOCAL && typeof run.agent === "string") {
      await commands.run("desk.agents.open", { agent: run.agent });
      return { opened: "agent" };
    }
    board.detail(run);
    return { opened: "detail" };
  });
  onRun("desk.fleet.review", async (run) => {
    await commands.run("endue.permissions.review", { approval: approval(run) });
    return { shown: true };
  });
  onRun("desk.fleet.deny", async (run) => {
    await commands.run("endue.permissions.deny", { approval: approval(run) });
    return { denied: true };
  });
  onRun("desk.fleet.stop", async (run) => {
    if (sourceOf(run) === OBSERVED)
      throw new Error("The desk did not start this run: stop it where it runs");
    // A waiting run is answered (Review, Deny) rather than stopped; an ended one has nothing to stop.
    if (run.status !== "running") throw new Error("Only a running run can be stopped");
    await commands.run("endue.permissions.cancel-run", { run: String(run.id), source: run.source });
    return { stopped: true };
  });
  onRun("desk.fleet.details", async (run) => {
    board.detail(run);
    return { shown: true };
  });
  onRun("desk.fleet.dismiss", async (run) => {
    await board.seen(String(run.id));
    return { dismissed: true };
  });
  onRun("desk.fleet.remind", async (run) => {
    await board.remind(run);
    return { at: run.resumesAt };
  });
  for (const [id, step] of /** @type {const} */ ([
    ["desk.fleet.next", 1],
    ["desk.fleet.previous", -1],
  ]))
    commands.on(id, (_args, from) => {
      personOnly(from);
      board.move(step);
      return {};
    });
  commands.on("desk.fleet.type", (args, from) => {
    personOnly(from);
    const type = args?.type;
    if (typeof type !== "string" || !TYPES.has(type)) throw new Error("Choose a type to show");
    board.type(type);
    return { type };
  });
}
