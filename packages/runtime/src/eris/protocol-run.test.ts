// Protocols at work (ADR 0622): a taught phrase is read back and kept on a yes, a clash is refused
// unless the person's phrase wins, steps run in order, a failed step stops the run unless it may go
// on, a halt stops it between steps, a step that cannot be taken back asks with its number, and
// "<routine name> 실행" starts that routine; "how far along?" names a running protocol's count, and
// the requests a run made are kept so undo takes them back as one.
import { afterEach, describe, expect, it, vi } from "vitest";
import { type AskDeskOptions, askDesk, settle } from "./ask-desk-test";
import { takeLine } from "./line-hooks";
import { useLines } from "./lines";
import { answerProgress, mountProgress } from "./progress-mount";
import { keptRun } from "./protocol-acts";
import { mountProtocols } from "./protocol-run";
import { PROTOCOLS, protocolsOf, VOICE_KNOWS } from "./protocols";

const { admitted } = vi.hoisted(() => ({
  admitted: vi.fn((_store: unknown, _task: { agent: string }): unknown => ({ batch: "batch-1" })),
}));
vi.mock("./delegation", async (original) => ({
  ...(await original<typeof import("./delegation")>()),
  admitTask: (store: unknown, task: { agent: string }) => admitted(store, task),
}));

let offs: (() => void)[] = [];
afterEach(() => {
  for (const off of offs) off();
  offs = [];
  admitted.mockClear();
});

type Knows = Record<string, { command?: boolean; shortcut?: string }>;
const MORNING = { id: "r-am", name: "Morning" };

async function protocolDesk(options: AskDeskOptions & { knows?: Knows } = {}) {
  const d = askDesk({ routines: [MORNING], ...options });
  const order: string[] = [];
  let lineReply = async (_text: string): Promise<unknown> => ({ text: "ok" });
  let routineRun = (_id: string): unknown => ({});
  admitted.mockImplementation((_store, task) => {
    order.push(`agent:${task.agent}`);
    return { batch: "batch-1" };
  });
  const commands = d.ctx.runtime.commands as unknown as {
    define(id: string, spec: { run(args?: unknown): unknown }): () => void;
  };
  offs.push(
    d.off,
    useLines(d.store, (text) => {
      order.push(`line:${text}`);
      return lineReply(text);
    }),
    commands.define("desk.routines.run", {
      run: (args) => {
        const { id } = args as { id: string };
        order.push(`routine:${id}`);
        return routineRun(id);
      },
    }),
    commands.define(VOICE_KNOWS, {
      run: (args) => options.knows?.[(args as { text: string }).text] ?? {},
    }),
    mountProtocols(d.ctx, d.core as never),
  );
  await settle(d);
  return {
    ...d,
    order,
    lines: (reply: (text: string) => Promise<unknown>) => {
      lineReply = reply;
    },
    routines: (run: (id: string) => unknown) => {
      routineRun = run;
    },
    take: (line: string) => takeLine(d.ctx, line),
  };
}

const step = (text: string, more = {}) => ({ kind: "line", text, ...more });
const workMode = (steps: unknown[]) => ({
  settings: { [PROTOCOLS]: [{ phrase: "work mode", steps }] },
});

describe("teaching a protocol", () => {
  it("reads it back and keeps it on a yes, drops it on a no", async () => {
    const d = await protocolDesk();
    await expect(d.take("When I say work mode, open Terminal, then run Morning")).resolves.toBe("");
    expect(d.said.at(-1)).toBe(
      "When you say “work mode”, I’ll do: open Terminal, run Morning. Shall I remember it?",
    );
    await expect(d.take("yes")).resolves.toBe("Remembered. Say “work mode” any time.");
    expect(protocolsOf(d.setting(PROTOCOLS))).toEqual([
      { phrase: "work mode", steps: [step("open Terminal"), { kind: "routine", ...MORNING }] },
    ]);

    const e = await protocolDesk();
    await d.take("When I say work mode, open Terminal");
    await e.take("When I say focus, open Music");
    await expect(e.take("no")).resolves.toBe("All right, I won’t remember it.");
    expect(e.setting(PROTOCOLS)).toBeUndefined();
  });

  it("refuses a phrase that clashes, unless the person's phrase wins", async () => {
    const d = await protocolDesk({
      knows: { "take a screenshot": { command: true }, focus: { shortcut: "Focus Time" } },
    });
    await expect(d.take("When I say take a screenshot, open Preview")).resolves.toBe(
      "“take a screenshot” is already a built-in voice command. Say it again ending with “use mine anyway” to make yours win.",
    );
    await expect(d.take("When I say focus, open Music")).resolves.toContain(
      "is already your shortcut Focus Time.",
    );
    await expect(d.take("When I say morning, open Mail")).resolves.toContain(
      "is already your routine Morning.",
    );
    expect(d.setting(PROTOCOLS)).toBeUndefined();

    await expect(
      d.take("When I say take a screenshot, open Preview, use mine anyway"),
    ).resolves.toBe("");
    await d.take("yes");
    expect(protocolsOf(d.setting(PROTOCOLS))).toEqual([
      { phrase: "take a screenshot", steps: [step("open Preview")], wins: true },
    ]);
  });

  it("refuses her own words and a teaching with no steps", async () => {
    const d = await protocolDesk();
    await expect(d.take("When I say stop, open Mail")).resolves.toBe(
      "“stop” is one of my own words, so I can’t use it.",
    );
    expect(d.setting(PROTOCOLS)).toBeUndefined();
  });
});

describe("running a protocol", () => {
  const three = [
    step("open Terminal"),
    { kind: "routine", ...MORNING },
    { kind: "agent", source: "local", agent: "codex", name: "Codex", task: "run the tests" },
  ];

  it("runs line, routine and agent steps in order and says each as it starts", async () => {
    const d = await protocolDesk(workMode(three));
    await expect(d.take("work mode, please")).resolves.toBe("Starting work mode (0/3).");
    await settle(d);
    await settle(d);
    expect(d.order).toEqual(["line:open Terminal", "routine:r-am", "agent:codex"]);
    expect(d.said.slice(-4)).toEqual([
      "work mode 1/3: open Terminal",
      "work mode 2/3: run Morning",
      "work mode 3/3: ask Codex to run the tests",
      "work mode is done (3/3).",
    ]);
  });

  it("stops at a failed step unless it may go on", async () => {
    const d = await protocolDesk(workMode(three));
    d.lines(async () => ({ text: "", reason: "failed" }));
    await d.take("work mode");
    await settle(d);
    expect(d.order).toEqual(["line:open Terminal"]);
    expect(d.said.at(-1)).toBe(
      "work mode stopped at step 1 (open Terminal): it failed. 0/3 done; nothing was undone.",
    );

    const e = await protocolDesk(
      workMode([step("open Terminal", { goOn: true }), ...three.slice(1)]),
    );
    e.lines(async () => undefined);
    e.routines(() => {
      throw new Error("no such routine");
    });
    await e.take("work mode");
    await settle(e);
    await settle(e);
    expect(e.order).toEqual(["line:open Terminal", "routine:r-am"]);
    expect(e.said.at(-1)).toBe(
      "work mode stopped at step 2 (run Morning): it failed. 1/3 done; nothing was undone.",
    );
  });

  it("an agent step with no queue fails", async () => {
    const d = await protocolDesk(workMode([three[2]]));
    admitted.mockImplementation(() => undefined);
    await d.take("work mode");
    await settle(d);
    expect(d.said.at(-1)).toContain("stopped at step 1 (ask Codex to run the tests): it failed.");
  });

  it("stops between steps once everything was stopped", async () => {
    const d = await protocolDesk(workMode(three));
    let finish = () => {};
    d.lines(() => new Promise((end) => (finish = () => end({ text: "ok" }))));
    await d.take("work mode");
    await settle(d);
    d.emit({ event: "brain.halted", data: { halted: true } });
    finish();
    await settle(d);
    expect(d.order).toEqual(["line:open Terminal"]);
    expect(d.said.at(-1)).toBe(
      "work mode stopped before step 2: everything was stopped. 1/3 done; nothing was undone.",
    );
  });

  it("asks with the number before a step that cannot be taken back; no stops the run", async () => {
    const steps = [step("send the report to the team"), step("open Mail")];
    const d = await protocolDesk(workMode(steps));
    await d.take("work mode");
    await settle(d);
    expect(d.order).toEqual([]);
    expect(d.said.at(-1)).toContain(
      "work mode, step 1: send the report to the team. It can’t be taken back. Shall I?",
    );
    await expect(d.take("yes")).resolves.not.toBe("Done, going ahead.");
    await d.take("38");
    await settle(d);
    await settle(d);
    expect(d.order).toEqual(["line:send the report to the team", "line:open Mail"]);

    const e = await protocolDesk(workMode(steps));
    await e.take("work mode");
    await settle(e);
    await e.take("no");
    await settle(e);
    expect(e.order).toEqual([]);
    expect(e.said.at(-1)).toBe("work mode stopped at step 1: you said no. 0/2 done.");
  });
});

describe("how far along a protocol is (#1322)", () => {
  it('"how far along?" names its count while a step runs, and that it just finished after', async () => {
    const d = await protocolDesk(workMode([step("open Terminal"), step("open Mail")]));
    const progress = mountProgress(d.ctx as never, {
      card: { running: () => false, at: () => undefined, progress: () => {} },
      show: () => {},
      every: () => () => {},
    });
    offs.push(progress.dispose);
    let finish = () => {};
    d.lines(() => new Promise((end) => (finish = () => end({ text: "ok" }))));
    await d.take("work mode");
    await settle(d);
    expect(answerProgress(d.ctx, "how far along?")?.line).toBe(
      "0 of 2 done, 0%. Now: open Terminal. 0 s in.",
    );
    finish();
    await settle(d);
    expect(answerProgress(d.ctx, "how far along?")?.line).toBe(
      "1 of 2 done, 50%. Now: open Mail. 0 s in.",
    );
    finish();
    await settle(d);
    expect(d.said.at(-1)).toBe("work mode is done (2/2).");
    expect(answerProgress(d.ctx, "how far along?")?.line).toBe("That just finished.");
  });
});

describe("undo after a protocol (#1395)", () => {
  it("keeps the requests the run made, so undo can take them back as one", async () => {
    const d = await protocolDesk(
      workMode([step("open Terminal"), { kind: "routine", ...MORNING }]),
    );
    const before = [{ request: "Tidy up", at: "t0", acts: [] }];
    let ledger = before;
    const call = d.call.getMockImplementation();
    d.call.mockImplementation(async (method: string, params?: unknown) =>
      method === "brain.acts" ? { requests: ledger } : call?.(method, params),
    );
    d.lines(async (text) => {
      ledger = [{ request: text, at: "t1", acts: [] }, ...ledger];
      return { text: "ok" };
    });
    d.routines(() => {
      ledger = [{ request: MORNING.name, at: "t2", acts: [] }, ...ledger];
      return {};
    });
    await d.take("work mode");
    await settle(d);
    await settle(d);
    expect(keptRun(d.store)).toEqual({
      phrase: "work mode",
      requests: [
        { request: "Morning", at: "t2" },
        { request: "open Terminal", at: "t1" },
      ],
    });
  });
});

describe("a routine by name", () => {
  it("starts the one routine the name means", async () => {
    const d = await protocolDesk();
    await expect(d.take("run Morning")).resolves.toBe("Started your routine Morning.");
    expect(d.order).toEqual(["routine:r-am"]);
    expect(d.take("run Nothing")).toBeUndefined();
  });

  it("asks for a rename when two routines share the name", async () => {
    const d = await protocolDesk({ routines: [MORNING, { id: "r-2", name: "morning" }] });
    await expect(d.take("Morning 실행")).resolves.toBe(
      "2 routines are named Morning. Rename one in Routines to run it by name.",
    );
    expect(d.order).toEqual([]);
  });
});
