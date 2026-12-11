// Test page: endue.routines (apps/routines) over the desk.* policies on the browser stub, with
// routines.* answered in memory as the core would: Run now starts a run that ends at once, done,
// with Eris's answer, and the stub tells the runtime with routines.changed. Never shipped.
import type { AppManifest, Routine, RoutineRun } from "@endue-ai/bridge";
import routinesManifest from "../../../../apps/routines/app.json";
import "../../src/desk.css";
import { browserCore } from "../../src/bridge/core";
import { createRuntime, ManualClock } from "../../src/index";

const manifests = import.meta.glob<AppManifest>("../../../../apps/*/app.json", {
  eager: true,
  import: "default",
});
const policies = Object.values(manifests).filter(
  (m) => m.id.startsWith("desk.") && m.id !== "desk.shell" && m.kind === "policy",
);

const routines = new Map<string, Routine>();
const runs: RoutineRun[] = [];
const AT = "2026-12-14T00:00:00Z";
const clock = new ManualClock();
const core = browserCore({
  manifests: [...policies, routinesManifest as AppManifest],
  handlers: {
    "routines.list": () => ({
      routines: [...routines.values()].map((routine) => ({
        routine,
        running: false,
        runsToday: runs.filter((r) => r.routineId === routine.id).length,
        ...(routine.enabled ? { nextAt: AT } : {}),
      })),
      held: [],
    }),
    "routines.set": ({ routine }) => {
      routines.set(routine.id, routine);
      return { routine: { routine, running: false, runsToday: 0, nextAt: AT } };
    },
    "routines.remove": ({ id }) => {
      routines.delete(id);
      return {};
    },
    "routines.runs": () => ({ runs: [...runs].reverse() }),
    "routines.run": ({ id }) => {
      const routine = routines.get(id);
      const run: RoutineRun = {
        runId: `r-${runs.length + 1}`,
        routineId: id,
        name: routine?.name ?? id,
        start: "person",
        state: "done",
        startedAt: AT,
        endedAt: AT,
        answer: "Two meetings today, and no run failed overnight.",
        calls: 2,
        did: ["endue.calendar.today"],
        waits: [],
      };
      runs.push(run);
      setTimeout(() => core.stub.emit({ event: "routines.changed", data: { routineId: id, run } }));
      return { runId: run.runId };
    },
    "routines.presence": () => ({ away: [] }),
  },
  open: () => {},
});
const runtime = createRuntime({
  root: document.getElementById("desk") as HTMLElement,
  bridge: core.client,
  clock,
  platform: "other",
  apps: { url: (id, path, revision) => `/apps/${id}/${path}?v=${revision}` },
});

window.__desk = { clock, runtime, stub: core.stub, commands: [] };
