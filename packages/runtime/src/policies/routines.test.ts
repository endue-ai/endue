// @vitest-environment jsdom
// desk.routines (ADR 0500): the desk.* commands over routines.*, the notices a run and a held call
// post, do-not-disturb holding them, and the one list of what ran while the person was away.
import {
  BridgeClient,
  browserStub,
  type Routine,
  type RoutineHeld,
  type RoutineRun,
  stubCommands,
} from "@endue-ai/bridge";
import { afterEach, describe, expect, it } from "vitest";
import { ManualClock } from "../clock";
import { PolicyHub } from "../hub";
import type { DeskContext } from "./context";
import { installNotify } from "./notify";
import { installRoutines } from "./routines";

const ROUTINE: Routine = {
  id: "morning",
  name: "Morning brief",
  when: { at: ["09:00"], days: ["mon", "tue", "wed", "thu", "fri"], zone: "Asia/Seoul" },
  line: "Tell me what is on today.",
  allow: ["endue.calendar.*"],
  output: "notice",
  missed: "once",
  enabled: true,
};

const RUN: RoutineRun = {
  runId: "r-1",
  routineId: "morning",
  name: "Morning brief",
  start: "time",
  state: "done",
  startedAt: "2026-12-14T00:00:00Z",
  endedAt: "2026-12-14T00:01:00Z",
  answer: "Two meetings today.",
  calls: 2,
  did: ["endue.calendar.today"],
  waits: [],
};

const HELD: RoutineHeld = {
  heldId: "h-1",
  routineId: "morning",
  runId: "r-1",
  command: "endue.mail.send",
  title: "Send mail",
  args: { to: "team" },
  heldAt: "2026-12-14T00:01:00Z",
  lapsesAt: "2026-12-15T00:01:00Z",
  state: "waiting",
};

function statusLine() {
  return document.createElement("footer");
}

function desk(away: RoutineRun[] = []) {
  const calls: [string, unknown][] = [];
  let routines: Routine[] = [];
  const registry = stubCommands((event) => stub.emit(event));
  const stub = browserStub({
    ...registry.handlers,
    "routines.list": () => {
      calls.push(["list", {}]);
      return {
        routines: routines.map((routine) => ({ routine, running: false, runsToday: 0 })),
        held: [HELD],
      };
    },
    "routines.set": ({ routine }) => {
      calls.push(["set", routine]);
      routines = [...routines.filter((r) => r.id !== routine.id), routine];
      return { routine: { routine, running: false, runsToday: 0 } };
    },
    "routines.remove": ({ id }) => {
      calls.push(["remove", id]);
      routines = routines.filter((r) => r.id !== id);
      return {};
    },
    "routines.run": ({ id }) => {
      calls.push(["run", id]);
      return { runId: "r-2" };
    },
    "routines.answer": ({ heldId, answer }) => {
      calls.push(["answer", { heldId, answer }]);
      return { held: { ...HELD, state: answer === "approve" ? "approved" : "denied" } };
    },
    "routines.presence": ({ present }) => {
      calls.push(["presence", present]);
      return { away: present ? away : [] };
    },
  });
  const bridge = new BridgeClient(stub);
  const hub = new PolicyHub(bridge);
  const ctx = {
    hub,
    bridge,
    clock: new ManualClock(),
    win: window,
    mounted: () => false,
  } as unknown as DeskContext;
  const notify = installNotify(ctx, statusLine());
  const policy = installRoutines(ctx, notify.notify);
  const run = (id: string, args?: unknown) => hub.commands.run(id, args);
  return { stub, hub, calls, notify, policy, run };
}

afterEach(() => {
  document.body.replaceChildren();
});

describe("desk.routines", () => {
  it("lists, adds, changes, pauses and removes routines through the bridge", async () => {
    const d = desk();
    await d.hub.commands.settled();
    await d.run("desk.routines.add", { routine: ROUTINE });
    await d.run("desk.routines.change", { routine: { ...ROUTINE, name: "Brief" } });
    await d.run("desk.routines.pause", { id: "morning", paused: true });
    const listed = (await d.run("desk.routines.list")) as { routines: { routine: Routine }[] };
    expect(listed.routines[0]?.routine).toMatchObject({ name: "Brief", enabled: false });
    await d.run("desk.routines.remove", { id: "morning" });
    // Add reads the ids there are, and pause the routine it then sets whole.
    expect(d.calls.map(([what]) => what)).toEqual([
      "list",
      "set",
      "list",
      "set",
      "list",
      "list",
      "set",
      "list",
      "list",
      "remove",
    ]);
  });

  it("a new routine never takes another's place, though names in Korean ask for one id", async () => {
    const d = desk();
    await d.hub.commands.settled();
    const add = (id: string, name: string, line = "x") =>
      d.run("desk.routines.add", { routine: { ...ROUTINE, id, name, line } });
    await add("routine", "아침 브리핑");
    await add("routine", "저녁 정리");
    await add("routine", "주간 보고");
    // The same name again is the same routine, said anew.
    await add("routine", "아침 브리핑", "Say the weather too.");
    // An id as long as an id may be stays one.
    const long = "a".repeat(64);
    await add(long, "가");
    await add(long, "나");
    const { routines } = (await d.run("desk.routines.list")) as {
      routines: { routine: Routine }[];
    };
    expect(routines.map((l) => [l.routine.id, l.routine.name])).toEqual([
      ["routine-2", "저녁 정리"],
      ["routine-3", "주간 보고"],
      ["routine", "아침 브리핑"],
      [long, "가"],
      [`${"a".repeat(62)}-2`, "나"],
    ]);
    expect(routines[2]?.routine.line).toBe("Say the weather too.");
  });

  it("an agent's add, change or remove always waits for approval, showing the whole routine", async () => {
    const d = desk();
    await d.hub.commands.settled();
    const info = (id: string) => d.hub.commands.list().find((c) => c.id === id);
    for (const id of ["desk.routines.add", "desk.routines.change", "desk.routines.remove"])
      expect(info(id)?.irreversible, id).toBe(true);
    expect(info("desk.routines.list")?.readOnly).toBe(true);
    // The held calls are the person's own to answer.
    await expect(
      d.hub.commands.run(
        "desk.routines.answer",
        { heldId: "h-1", answer: "approve" },
        "agent:eris",
      ),
    ).rejects.toThrow(/person/);
  });

  it("a finished run says its answer, and a held call's notice says Eris asks, with no buttons", async () => {
    const d = desk();
    await d.hub.commands.settled();
    d.stub.emit({ event: "routines.changed", data: { routineId: "morning", run: RUN } });
    d.stub.emit({ event: "routines.changed", data: { routineId: "morning", held: HELD } });
    // The history is newest first.
    const [held, answer] = d.notify.notifications.history();
    expect(answer).toMatchObject({ title: "Morning brief", body: "Two meetings today." });
    expect(held?.title).toBe("Morning brief waits for you: Send mail");
    expect(held?.body).toMatch(/Eris asks/);
    // Approvals are answered to Eris in words (ADR 0621), never on a button.
    expect(held?.actions ?? []).toEqual([]);
  });

  it("do-not-disturb holds a run's notices, not the run", async () => {
    const d = desk();
    d.hub.settings.set("desk.notify.dnd", true);
    await d.hub.commands.settled();
    d.stub.emit({ event: "routines.changed", data: { routineId: "morning", run: RUN } });
    expect(d.notify.notifications.current()).toBeNull();
    expect(d.notify.notifications.history()[0]).toMatchObject({ held: true });
  });

  it("coming back, one notice lists what ran while the person was away", async () => {
    const d = desk([RUN, { ...RUN, runId: "r-0", name: "Inbox", state: "failed" }]);
    await d.hub.commands.settled();
    await d.policy.presence(false);
    await d.policy.presence(true);
    const notices = d.notify.notifications.history();
    expect(notices).toHaveLength(1);
    expect(notices[0]?.title).toBe("While you were away: 2 routines ran");
    expect(notices[0]?.body).toBe("Morning brief: done\nInbox: failed");
  });
});
