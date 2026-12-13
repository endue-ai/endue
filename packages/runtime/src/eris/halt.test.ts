// @vitest-environment jsdom
// "Stop everything" (JV-10, ADR 0620): the desk's commands ask the core, and what the core
// stopped is said, noticed, and joined by her voice and the delegated tasks queued here.
import type { BrainHalted, BridgeEvent } from "@endue-ai/bridge";
import { describe, expect, it, vi } from "vitest";
import type { ShellCtx } from "../shell/context";
import { emptyState, Store } from "../shell/state";
import type { Helper } from "./delegation";
import { haltLine, mountHalt, RESUME_ALL, STOP_ALL } from "./halt";
import { haltIntent } from "./halt-intent";

const NONE: BrainHalted = { turns: 0, routines: [], agents: [], computer: false };

function task(id: string, state: Helper["state"], source: Helper["source"] = "local"): Helper {
  return {
    id,
    batch: "batch-1",
    agent: "codex",
    name: "Codex",
    task: "x",
    source,
    state,
    text: "",
  };
}

function desk(helpers: Helper[] = [], speaking = false) {
  const store = new Store(emptyState("en"));
  store.set({ helpers });
  const said: string[] = [];
  const notices: unknown[] = [];
  const defined = new Map<string, { run: (args?: unknown) => unknown }>();
  const ran: { id: string; args: unknown }[] = [];
  const run = vi.fn(async (id: string, args?: unknown) => {
    ran.push({ id, args });
    if (id === "desk.eris.stop") return speaking ? undefined : { said: "nothing" };
    if (id === "desk.eris.stop-task") {
      const row = helpers.find((h) => h.id === (args as { id: string }).id);
      if (row?.source === "endue" && row.state === "running") throw new Error("endue");
      return { id: row?.id, state: "stopped" };
    }
    return defined.get(id)?.run(args);
  });
  const listeners = new Set<(event: BridgeEvent) => void>();
  const spoken: string[] = [];
  const ctx = {
    store,
    eris: { say: (text: string) => said.push(text), setState: () => {} },
    bridge: {},
    runtime: {
      notify: (notice: unknown) => notices.push(notice),
      commands: {
        define: (id: string, spec: { run: (args?: unknown) => unknown }) => {
          defined.set(id, spec);
          return () => defined.delete(id);
        },
        has: (id: string) => id === "desk.eris.stop" || defined.has(id),
        run,
      },
    },
  } as unknown as ShellCtx;
  const core = {
    onEvent: (listener: (event: BridgeEvent) => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    call: vi.fn(async (_method: string, _params?: unknown): Promise<unknown> => ({ halted: true })),
  };
  const off = mountHalt(ctx, core as never, {
    speak: (line) => {
      spoken.push(line);
      return null;
    },
  });
  const emit = async (data: { halted: boolean; stopped?: BrainHalted }) => {
    for (const listener of listeners) listener({ event: "brain.halted", data } as BridgeEvent);
    await new Promise((settle) => setTimeout(settle, 0));
  };
  return { ctx, core, said, notices, defined, ran, emit, off, spoken };
}

describe("stop everything", () => {
  it("asks the core to halt and to resume", async () => {
    const d = desk();
    await d.defined.get(STOP_ALL)?.run();
    expect(d.core.call).toHaveBeenLastCalledWith("brain.halt", {});
    await d.defined.get(RESUME_ALL)?.run();
    expect(d.core.call).toHaveBeenLastCalledWith("brain.halt", { resume: true });
    d.off();
    expect(d.defined.size).toBe(0);
  });

  it("ends her voice, stops the tasks queued here and says what stopped", async () => {
    const helpers = [
      task("batch-1-1", "running"),
      task("batch-1-2", "queued"),
      task("batch-1-3", "running", "endue"),
      task("batch-1-4", "done"),
    ];
    const d = desk(helpers, true);
    const stopped = { turns: 1, routines: ["Morning"], agents: ["Codex"], computer: true };
    await d.emit({ halted: true, stopped });
    const stops = d.ran.filter((r) => r.id === "desk.eris.stop-task").map((r) => r.args);
    expect(stops).toEqual([{ id: "batch-1-1" }, { id: "batch-1-2" }, { id: "batch-1-3" }]);
    expect(d.ran[0]?.id).toBe("desk.eris.stop");
    expect(d.said).toEqual([
      "I stopped everything: my answer, delegated tasks (2), routines: Morning, runs of Codex, control of the computer. Nothing already done was undone. 1 given to endue AI go on there.",
    ]);
    expect(d.notices).toEqual([
      expect.objectContaining({
        level: "warning",
        title: "Everything is stopped",
        actions: [{ label: "Resume", command: RESUME_ALL }],
      }),
    ]);
    // Resumed: she says so, and resuming again says nothing was stopped.
    await d.emit({ halted: false });
    expect(d.said.at(-1)).toBe("Everything goes on again: routines and control of the computer.");
    expect(await d.defined.get(RESUME_ALL)?.run()).toEqual({ said: "Nothing is stopped." });
  });

  it("names what of her stopped request can be undone", async () => {
    const d = desk();
    const acts = {
      requests: [
        {
          request: "Tidy up",
          at: "2026-12-12T11:00:00Z",
          stopped: true,
          acts: [
            { command: "desk.windows.tile", title: "Tile windows", undo: "can" },
            { command: "endue.mail.send-message", title: "Send message", undo: "cannot" },
          ],
        },
        { request: "Earlier", at: "2026-12-12T10:00:00Z", acts: [] },
      ],
    };
    d.core.call.mockImplementation(async (method: string) =>
      method === "brain.acts" ? acts : { halted: true },
    );
    await d.emit({ halted: true, stopped: { ...NONE, turns: 1 } });
    expect(d.core.call).toHaveBeenCalledWith("brain.acts", {});
    expect(d.said).toEqual([
      'I stopped everything: my answer. Nothing already done was undone. Of what I had done, these can be undone: Tile windows. Say "undo that" to take them back.',
    ]);
  });

  it("says when nothing was running that routine starts wait", async () => {
    const d = desk();
    await d.emit({ halted: true, stopped: NONE });
    expect(d.said).toEqual(["Nothing was running. New routine starts wait until you resume."]);
  });

  it("names each routine and agent once, in the desk's language", () => {
    const stopped = { turns: 0, routines: ["A", "A"], agents: ["Codex", "Codex"], computer: false };
    expect(haltLine("ko", stopped, { spoke: false, tasks: 0, endue: 0 })).toBe(
      "전부 멈췄어요: 루틴 A, Codex 실행. 이미 한 일은 되돌리지 않았어요.",
    );
  });

  it("names each shortcut it ended once, and reads a report without shortcuts as before", () => {
    const stopped = { ...NONE, shortcuts: ["영화 모드", "영화 모드", "Morning"] };
    expect(haltLine("ko", stopped, { spoke: false, tasks: 0, endue: 0 })).toBe(
      "전부 멈췄어요: 단축어 영화 모드, Morning. 이미 한 일은 되돌리지 않았어요.",
    );
    expect(haltLine("en", stopped, { spoke: false, tasks: 0, endue: 0 })).toBe(
      "I stopped everything: shortcuts: 영화 모드, Morning. Nothing already done was undone.",
    );
    for (const lang of ["ja", "zh", "fr", "de"] as const) {
      expect(haltLine(lang, stopped, { spoke: false, tasks: 0, endue: 0 })).toContain("Morning");
    }
    expect(haltLine("en", NONE, { spoke: false, tasks: 0, endue: 0 })).not.toContain("shortcut");
  });

  it("reads a typed stop or resume in the desk's languages", () => {
    for (const line of ["전부 멈춰", "다 멈춰.", "Stop everything!", "全部止めて", "Arrête tout"])
      expect(haltIntent(line), line).toBe(STOP_ALL);
    for (const line of ["재개해", "Resume everything", "全部恢复", "Alles fortsetzen"])
      expect(haltIntent(line), line).toBe(RESUME_ALL);
    for (const line of ["멈춰", "stop", "전부 멈춰서 보여 줘", "stop everything you know about"])
      expect(haltIntent(line), line).toBeNull();
  });
});
