/**
 * desk.routines (ADR 0500): the desk.* commands over the core's routines.*, which the runtime alone
 * may call. A run that ends says its answer in a notice; a call held for the person is noticed,
 * and Eris asks it, to be answered in words (ADR 0621). Do-not-disturb holds the notices, never the runs (the notify policy). The runtime
 * tells the core whether the person is at the desk: present on their input, at most once a minute,
 * and away when the desk goes out of sight. Coming back, one notice lists what ran while they were
 * away. Agents may list and propose; adding, changing and removing always wait for the person.
 */
import type {
  Routine,
  RoutineHeld,
  RoutineRun,
  RoutineRunState,
  RoutinesChangedData,
  RoutinesListResult,
} from "@endue-ai/bridge";
import { CommandError } from "../commands";
import type { NoticeInput } from "../notify";
import { type DeskContext, disposer, type Installed } from "./context";
import { ROUTINES_TOOLS } from "./routines-specs";
import { type PolicyKey, policyWords } from "./words";

export interface RoutinesPolicy extends Installed {
  /** Tell the core whether the person is at the desk; coming back posts what ran meanwhile. */
  presence(present: boolean): Promise<void>;
}

/** Input this close to the last one does not tell the core again. */
const PRESENCE_EVERY_MS = 60_000;
const OWNER = "desk";
const ANSWER = "desk.routines.answer";
/** How a run stands, as a list of runs names it. */
const STATES: Record<RoutineRunState, PolicyKey> = {
  running: "routinesStateRunning",
  done: "routinesStateDone",
  failed: "routinesStateFailed",
  stopped: "routinesStateStopped",
  limited: "routinesStateLimited",
  skipped: "routinesStateSkipped",
};
/** What a run that ended without an answer says. */
const ENDED: Record<Exclude<RoutineRunState, "running" | "skipped">, PolicyKey> = {
  done: "routinesEndedDone",
  failed: "routinesEndedFailed",
  stopped: "routinesEndedStopped",
  limited: "routinesEndedLimited",
};

const routineOf = (args: unknown): Routine => {
  const routine = (args as { routine?: Routine } | undefined)?.routine;
  if (!routine || typeof routine !== "object") throw new CommandError("failed", "Give a routine");
  return routine;
};
const idOf = (args: unknown): string => {
  const id = (args as { id?: unknown } | undefined)?.id;
  if (typeof id !== "string") throw new CommandError("failed", "Give a routine's id");
  return id;
};

export function installRoutines(
  ctx: DeskContext,
  notify: (input: NoticeInput) => unknown,
): RoutinesPolicy {
  const { bridge, hub } = ctx;
  const { commands } = hub;
  const say = policyWords(ctx);
  const offs = disposer();
  // Each routine's name, for the notice of a call it held.
  const names = new Map<string, string>();
  const list = async (): Promise<RoutinesListResult> => {
    const listed = await bridge.call("routines.list", {});
    for (const { routine } of listed.routines) names.set(routine.id, routine.name);
    return listed;
  };
  const set = async (routine: Routine) => {
    await bridge.call("routines.set", { routine });
    return list();
  };
  /**
   * A new routine never takes the place of another: an id is letters a-z and digits, so two names in
   * Korean ask for the same one. Said again under its own name, it is the same routine.
   */
  const add = async (routine: Routine) => {
    const { routines } = await list();
    const taken = new Map(routines.map((l) => [l.routine.id, l.routine.name]));
    let { id } = routine;
    for (let n = 2; taken.has(id) && taken.get(id) !== routine.name; n += 1)
      id = `${routine.id.slice(0, 64 - `-${n}`.length)}-${n}`;
    return set({ ...routine, id });
  };
  const define = (id: string, spec: Parameters<typeof commands.define>[1]) =>
    offs.add(commands.define(id, spec));

  define("desk.routines.list", {
    title: () => say("routinesList"),
    owner: OWNER,
    agent: ROUTINES_TOOLS.list,
    run: () => list(),
  });
  define("desk.routines.add", {
    title: () => say("routinesAdd"),
    owner: OWNER,
    agent: ROUTINES_TOOLS.add,
    run: async (args) => add(routineOf(args)),
  });
  define("desk.routines.change", {
    title: () => say("routinesChange"),
    owner: OWNER,
    agent: ROUTINES_TOOLS.change,
    run: (args) => set(routineOf(args)),
  });
  define("desk.routines.pause", {
    title: () => say("routinesPause"),
    owner: OWNER,
    agent: ROUTINES_TOOLS.pause,
    run: async (args) => {
      const id = idOf(args);
      const paused = (args as { paused?: unknown }).paused === true;
      const found = (await list()).routines.find((l) => l.routine.id === id);
      if (!found) throw new CommandError("failed", `No routine ${id}`);
      return set({ ...found.routine, enabled: !paused });
    },
  });
  define("desk.routines.remove", {
    title: () => say("routinesRemove"),
    owner: OWNER,
    agent: ROUTINES_TOOLS.remove,
    run: async (args) => {
      await bridge.call("routines.remove", { id: idOf(args) });
      return {};
    },
  });
  define("desk.routines.runs", {
    title: () => say("routinesRuns"),
    owner: OWNER,
    agent: ROUTINES_TOOLS.runs,
    run: (args) => {
      const { id, limit } = (args ?? {}) as { id?: string; limit?: number };
      return bridge.call("routines.runs", { ...(id ? { id } : {}), ...(limit ? { limit } : {}) });
    },
  });
  define("desk.routines.run", {
    title: () => say("routinesRun"),
    owner: OWNER,
    run: (args) => bridge.call("routines.run", { id: idOf(args) }),
  });
  define("desk.routines.stop", {
    title: () => say("routinesStop"),
    owner: OWNER,
    run: (args) => bridge.call("routines.stop", { id: idOf(args) }),
  });
  define(ANSWER, {
    title: () => say("routinesAnswer"),
    owner: OWNER,
    run: (args, { caller }) => {
      if (caller?.startsWith("agent:"))
        throw new CommandError("failed", "Only the person answers what a routine held");
      const { heldId, answer } = (args ?? {}) as { heldId?: string; answer?: string };
      if (typeof heldId !== "string" || (answer !== "approve" && answer !== "deny"))
        throw new CommandError("failed", "Give a heldId and approve or deny");
      return bridge.call("routines.answer", { heldId, answer });
    },
  });

  const ran = (run: RoutineRun) => {
    names.set(run.routineId, run.name);
    if (run.state === "running" || run.state === "skipped") return;
    const level = run.state === "done" ? "info" : "warning";
    const body = run.answer ?? say(ENDED[run.state]);
    notify({ caller: OWNER, title: run.name, body, level });
  };
  const held = (call: RoutineHeld) => {
    if (call.state !== "waiting") return;
    const name = names.get(call.routineId) ?? call.routineId;
    // Eris asks it, and the person answers her in words (ADR 0621): no button here.
    notify({
      caller: OWNER,
      title: say("routinesWaits", { name, call: call.title }),
      body: say("routinesWaitsBody"),
      level: "warning",
    });
  };
  offs.add(
    bridge.onEvent((event) => {
      if (event.event !== "routines.changed") return;
      const data: RoutinesChangedData = event.data;
      if (data.run) ran(data.run);
      if (data.held) held(data.held);
    }),
  );

  let told = Number.NEGATIVE_INFINITY;
  let present: boolean | undefined;
  const presence = async (now: boolean) => {
    const at = ctx.clock.now();
    if (now && present === true && at - told < PRESENCE_EVERY_MS) return;
    present = now;
    told = at;
    const { away } = await bridge.call("routines.presence", { present: now });
    if (away.length === 0) return;
    notify({
      caller: OWNER,
      title: say("routinesAway", { count: away.length }),
      body: away.map((run) => `${run.name}: ${say(STATES[run.state])}`).join("\n"),
      level: "info",
    });
  };
  const win = ctx.win;
  if (win) {
    const active = () => void presence(true).catch(() => {});
    const seen = () => void presence(win.document.visibilityState !== "hidden").catch(() => {});
    for (const kind of ["keydown", "pointerdown"] as const) {
      win.addEventListener(kind, active, { capture: true, passive: true });
      offs.add(() => win.removeEventListener(kind, active, { capture: true }));
    }
    win.document.addEventListener("visibilitychange", seen);
    offs.add(() => win.document.removeEventListener("visibilitychange", seen));
  }

  return { presence, dispose: offs.dispose };
}
