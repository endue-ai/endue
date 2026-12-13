/**
 * An agent's routines changed on the browser stub (ADR 0753; fixtures and the dev page, never
 * shipped), as the core's studio.routines.update, studio.routines.run and studio.routines.remove
 * answer, to the shell alone: one turned on or paused (never a one-time one), run now (a one-time
 * one refused, and a second run while the first is still held in `running`), and deleted.
 */
import { StubError, type StubHandlers, type StudioRoutine } from "@endue-ai/bridge";
import type { StudioSide } from "./studio-side";
import type { StudioSideBridge } from "./types";

type Method = "studio.routines.update" | "studio.routines.run" | "studio.routines.remove";

export function routineHandlers(
  side: StudioSide,
  gate: (caller: string | undefined) => void,
  at: () => string,
): StubHandlers {
  const find = (method: Method, routineId: string, caller: string | undefined) => {
    gate(caller);
    if (caller !== "desk") throw new StubError("permission_denied", "only the shell changes this");
    const message = side.failing[method];
    if (message) throw new StubError("io_error", message);
    for (const [agentId, rows] of Object.entries(side.routines)) {
      const at = rows.findIndex((r) => r.id === routineId);
      if (at >= 0) return { agentId, rows, at, routine: rows[at] as StudioRoutine };
    }
    throw new StubError("not_found", "routine not found");
  };
  return {
    "studio.routines.update": ({ routineId, enabled }, caller) => {
      const { routine } = find("studio.routines.update", routineId, caller);
      if (routine.oneTime)
        throw new StubError("already_exists", "one-time schedules cannot be paused");
      routine.enabled = enabled;
      return { routine: structuredClone(routine) };
    },
    "studio.routines.run": ({ routineId }, caller) => {
      const { routine } = find("studio.routines.run", routineId, caller);
      if (routine.oneTime) return { refused: "one_time" };
      if (side.running.includes(routine.id)) return { refused: "overlap" };
      side.running.push(routine.id);
      return { startedAt: at() };
    },
    "studio.routines.remove": ({ routineId }, caller) => {
      const { agentId, rows, at } = find("studio.routines.remove", routineId, caller);
      side.routines[agentId] = rows.filter((_, i) => i !== at);
      return { removed: true };
    },
  };
}

/** The side bridge's routine changes over a stub's handlers, as the shell calls them. */
export function routineCalls(
  handlers: StubHandlers,
  scope: { permission: "studio:manage" },
): Pick<StudioSideBridge, "setRoutine" | "runRoutine" | "removeRoutine"> {
  const call = <M extends Method>(method: M) => {
    const handler = handlers[method];
    if (!handler) throw new Error(`the studio stub has no ${method}`);
    return handler;
  };
  return {
    setRoutine: async (routineId, enabled) =>
      (await call("studio.routines.update")({ routineId, enabled, scope }, "desk")).routine,
    runRoutine: async (routineId) => call("studio.routines.run")({ routineId, scope }, "desk"),
    async removeRoutine(routineId) {
      await call("studio.routines.remove")({ routineId, scope }, "desk");
    },
  };
}
