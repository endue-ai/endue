// @vitest-environment jsdom
// Undo what she just did (JV-19, ADR 0655): the desk's commands ask the core, and she says what
// she undid, what cannot be undone, what came after, or what she did and which can be undone; a
// protocol run still on top goes back and comes again as one (#1395).
import type { BrainActsResult, BrainUndoResult, BridgeEvent } from "@endue-ai/bridge";
import { describe, expect, it, vi } from "vitest";
import { loadMetrics, saveMetrics } from "../metrics/count";
import { localDay, METRICS_KEY, type TallyState } from "../metrics/tally";
import type { ShellCtx } from "../shell/context";
import { emptyState, Store } from "../shell/state";
import { keepRun } from "./protocol-acts";
import { actsLine, HER_ACTS, mountUndo, REDO_HERS, UNDO_HERS, undoFirst, undoLine } from "./undo";
import { undoIntent } from "./undo-intent";

const T0 = new Date(2026, 11, 12, 15, 0).getTime();

const UNDONE: BrainUndoResult = {
  request: "Tidy my windows, send Mina the notes and go dark",
  done: ["Appearance", "Tile windows"],
  kept: ["Send message"],
  invocations: ["i-1", "i-2"],
};

const ACTS: BrainActsResult = {
  requests: [
    {
      request: "Tidy up",
      at: "2026-12-12T11:00:00Z",
      acts: [
        { command: "desk.windows.tile", title: "Tile windows", undo: "can" },
        { command: "endue.mail.send-message", title: "Send message", undo: "cannot" },
        { command: "endue.mail.show", title: "Show mail", undo: "nothing" },
        { command: "endue.system.appearance", title: "Appearance", undo: "undone" },
      ],
    },
  ],
};

function desk(answers: Record<string, unknown>, failed: Record<string, string> = {}) {
  const store = new Store(emptyState("en"));
  const said: string[] = [];
  const spoken: string[] = [];
  const defined = new Map<string, { run: (args?: unknown) => unknown }>();
  const listeners = new Set<(event: BridgeEvent) => void>();
  const kept = new Map<string, unknown>();
  const ctx = {
    store,
    wall: () => T0,
    eris: { say: (text: string) => said.push(text), setState: () => {} },
    bridge: {
      storage: {
        get: async (key: string) => kept.get(key),
        set: async (key: string, value: unknown) => void kept.set(key, value),
      },
    },
    runtime: {
      notify: () => {},
      settings: { get: () => undefined },
      commands: {
        define: (id: string, spec: { run: (args?: unknown) => unknown }) => {
          defined.set(id, spec);
          return () => defined.delete(id);
        },
      },
    },
  } as unknown as ShellCtx;
  const call = vi.fn(async (method: string, params: { redo?: boolean }) => {
    const key = method === "brain.undo" && params.redo ? "brain.redo" : method;
    const answer = answers[key];
    // The inverses she started answer once she listens.
    const ids = (answer as BrainUndoResult | undefined)?.invocations ?? [];
    setTimeout(() => {
      for (const invocationId of ids) {
        const error = failed[invocationId];
        const data = error
          ? {
              invocationId,
              id: "x",
              caller: "desk",
              ok: false,
              error: { code: "failed", message: error },
            }
          : { invocationId, id: "x", caller: "desk", ok: true };
        for (const listener of listeners) listener({ event: "cmd.answered", data } as BridgeEvent);
      }
    }, 0);
    return answer;
  });
  const core = {
    call,
    onEvent: (listener: (event: BridgeEvent) => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
  const off = mountUndo(ctx, core as never, {
    speak: (line) => {
      spoken.push(line);
      return null;
    },
  });
  const run = (id: string, args?: unknown) => defined.get(id)?.run(args);
  const counts = async () => {
    await loadMetrics(ctx);
    await saveMetrics(ctx);
    return (kept.get(METRICS_KEY) as TallyState | undefined)?.days[localDay(T0)]?.counts ?? {};
  };
  return { store, call, said, spoken, defined, off, run, counts };
}

describe("undo what she just did", () => {
  it("asks the core to undo her last request and names what cannot be undone", async () => {
    const d = desk({ "brain.undo": UNDONE });
    const done = await d.run(UNDO_HERS);
    expect(d.call).toHaveBeenCalledWith("brain.undo", {});
    const line = "I undid Appearance, Tile windows. Send message cannot be undone.";
    expect(done).toEqual({ said: line, done: true });
    expect(d.said).toEqual([line]);
  });

  it("redoes it, and says when there is nothing", async () => {
    const d = desk({ "brain.redo": { ...UNDONE, kept: [] }, "brain.undo": { done: [], kept: [] } });
    expect(await d.run(REDO_HERS)).toEqual({
      said: "I did it again: Appearance, Tile windows.",
      done: true,
    });
    expect(d.call).toHaveBeenLastCalledWith("brain.undo", { redo: true });
    expect(await d.run(UNDO_HERS)).toEqual({
      said: "There is nothing of mine to undo.",
      done: false,
    });
    expect((await d.counts())["request.undone"]).toBeUndefined();
  });

  it("takes back one turn, as its card asks, whatever protocol ran last", async () => {
    const d = desk({ "brain.undo": UNDONE, "brain.redo": UNDONE });
    await d.run(UNDO_HERS, { turn: "turn-7" });
    expect(d.call).toHaveBeenLastCalledWith("brain.undo", { turnId: "turn-7" });
    await d.run(REDO_HERS, { turn: "turn-7" });
    expect(d.call).toHaveBeenLastCalledWith("brain.undo", { redo: true, turnId: "turn-7" });
    expect(d.said).toHaveLength(2);
    // What is no turn's id is not passed on: the newest request goes back, as ever.
    await d.run(UNDO_HERS, { turn: "" });
    expect(d.call).toHaveBeenLastCalledWith("brain.undo", {});
  });

  it("counts a request taken back for her quality page", async () => {
    const d = desk({ "brain.undo": UNDONE });
    await d.run(UNDO_HERS);
    expect((await d.counts())["request.undone"]).toBe(1);
  });

  it("says what came after when it blocks, and why an inverse failed", async () => {
    const after = { request: "Go dark", done: [], kept: [], after: ["Appearance"] };
    expect(undoLine("en", after, false)).toBe(
      "I undid nothing: Appearance changed the same thing after me. Undo that first if you want mine undone.",
    );
    const d = desk({ "brain.undo": UNDONE }, { "i-2": "the window is gone" });
    expect(await d.run(UNDO_HERS)).toEqual({
      said: "I undid Appearance, Tile windows. I stopped half way: the window is gone. Send message cannot be undone.",
      done: true,
    });
  });

  it("answers a spoken undo first, quietly, and passes any other line on", async () => {
    const run = vi.fn(async (_id: string, _args?: unknown) => ({ said: "I undid Appearance." }));
    const ctx = { runtime: { commands: { has: (id: string) => id === UNDO_HERS, run } } };
    const brain = vi.fn(async (text: string) => ({ text: `brain: ${text}` }));
    const answer = undoFirst(ctx as never, brain);
    expect(await answer("방금 한 거 되돌려")).toEqual({ text: "I undid Appearance." });
    expect(run).toHaveBeenCalledWith(UNDO_HERS, { quiet: true });
    expect(await answer("메일 확인해줘")).toEqual({ text: "brain: 메일 확인해줘" });
    expect(brain).toHaveBeenCalledTimes(1);
    const soFar = vi.fn();
    const voice = new Int16Array([7]);
    await answer("메일 확인해줘", soFar, voice);
    expect(brain).toHaveBeenLastCalledWith("메일 확인해줘", soFar, voice);
  });

  it("returns the line without saying it for her spoken turn", async () => {
    const d = desk({ "brain.undo": UNDONE });
    const done = (await d.run(UNDO_HERS, { quiet: true })) as { said: string };
    expect(done.said).toContain("I undid");
    expect(d.said).toEqual([]);
  });

  it("says what she did for her last request and which acts can be undone", async () => {
    const d = desk({ "brain.acts": ACTS });
    expect(await d.run(HER_ACTS)).toEqual({
      said: 'For "Tidy up" I did: Tile windows (can be undone), Send message (cannot be undone), Show mail, Appearance (undone).',
    });
    expect(actsLine("ko", { requests: [] })).toBe("최근에 한 일이 없어요.");
    expect(undoLine("ko", UNDONE, false)).toBe(
      "되돌렸어요: Appearance, Tile windows. 되돌릴 수 없는 일: Send message.",
    );
    d.off();
    expect(d.defined.size).toBe(0);
  });

  it("reads undo, redo and what she did in the desk's languages", () => {
    for (const line of [
      "되돌려",
      "방금 한 거 되돌려",
      "Undo that.",
      "取り消して",
      "撤销",
      "Annule ça",
      "Mach das rückgängig",
    ])
      expect(undoIntent(line), line).toBe(UNDO_HERS);
    for (const line of ["다시 해", "Redo", "やり直して", "重做", "Refais", "Wiederhole das"])
      expect(undoIntent(line), line).toBe(REDO_HERS);
    for (const line of [
      "방금 뭐 했어?",
      "What did you just do?",
      "今何したの",
      "你刚才做了什么",
      "Qu'as-tu fait ?",
      "Was hast du gerade gemacht?",
    ])
      expect(undoIntent(line), line).toBe(HER_ACTS);
    for (const line of [
      "되돌려 놓은 파일 보여 줘",
      "undo the last commit in git",
      "전부 멈춰",
      "다시 시작",
    ])
      expect(undoIntent(line), line).toBeNull();
  });
});

describe("a protocol run (#1395)", () => {
  const act = (title: string) => ({ command: "x", title, undo: "can" as const });
  const LISTED: BrainActsResult = {
    requests: [
      { request: "Go dark", at: "2026-12-12T11:02:00Z", acts: [act("Appearance")] },
      { request: "Tile my windows", at: "2026-12-12T11:01:00Z", acts: [act("Tile windows")] },
      ...ACTS.requests,
    ],
  };
  const RUN = {
    phrase: "work mode",
    requests: LISTED.requests.slice(0, 2).map(({ request, at }) => ({ request, at })),
  };

  it("goes back and comes again as one while its requests are her newest", async () => {
    const d = desk({ "brain.acts": LISTED, "brain.undo": UNDONE, "brain.redo": UNDONE });
    keepRun(d.store, RUN);
    await d.run(UNDO_HERS);
    expect(d.call).toHaveBeenLastCalledWith("brain.undo", { requests: 2 });
    await d.run(REDO_HERS);
    expect(d.call).toHaveBeenLastCalledWith("brain.undo", { redo: true, requests: 2 });
    expect(await d.run(HER_ACTS)).toEqual({
      said: 'For "work mode" I did: Tile windows (can be undone), Appearance (can be undone).',
    });
  });

  it("is one request again once she did something newer", async () => {
    const newer = { request: "Open Mail", at: "2026-12-12T11:05:00Z", acts: [act("Open Mail")] };
    const d = desk({
      "brain.acts": { requests: [newer, ...LISTED.requests] },
      "brain.undo": UNDONE,
    });
    keepRun(d.store, RUN);
    await d.run(UNDO_HERS);
    expect(d.call).toHaveBeenLastCalledWith("brain.undo", {});
    expect(await d.run(HER_ACTS)).toEqual({
      said: 'For "Open Mail" I did: Open Mail (can be undone).',
    });
  });
});
