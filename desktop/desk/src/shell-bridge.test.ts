import {
  type BrainStatusResult,
  type BrainTurnKind,
  type BridgeAdapter,
  BridgeClient,
  type BridgeEvent,
  browserStub,
  type StubHandlers,
} from "@endue-ai/bridge";
import { describe, expect, test } from "vitest";
import { shellBridge } from "./shell-bridge";

const SCOPE = { permission: "brain:converse" };
const READ_ONLY = "This conversation is open on another desk now, so this one is read-only.";

/** The shell bridge over the browser stub, counting the event listeners it holds. */
function setup(handlers: StubHandlers = {}) {
  const stub = browserStub(handlers);
  let listening = 0;
  const adapter: BridgeAdapter = {
    name: "test",
    call: (request, caller) => stub.call(request, caller),
    onEvent: (listener) => {
      listening += 1;
      const off = stub.onEvent(listener);
      return () => {
        listening -= 1;
        off();
      };
    },
  };
  const calls = () => stub.calls.map(({ method, params }) => ({ method, params }));
  return {
    stub,
    bridge: shellBridge(new BridgeClient(adapter)),
    calls,
    listening: () => listening,
  };
}

const turn = (turnId: string, kind: BrainTurnKind, text?: string): BridgeEvent => ({
  event: "brain.turn",
  data: text === undefined ? { turnId, kind } : { turnId, kind, text },
});

/** Let pending bridge answers arrive. */
const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("the shell bridge over the core", () => {
  test("shows the stored first-run name without treating onboarding as an authenticated account", async () => {
    let value: unknown = { name: "  Mira  ", token: "not-a-user-field" };
    const { bridge, calls, stub } = setup({
      "store.get": (_, caller) => (caller === "endue.onboarding" ? { value } : {}),
    });
    await expect(bridge.user?.info()).resolves.toEqual({ name: "Mira" });
    expect(calls()).toEqual([{ method: "store.get", params: { key: "first-run" } }]);
    expect(stub.log[0]?.caller).toBe("endue.onboarding");
    for (value of [null, {}, { name: 12 }, { name: "   " }])
      await expect(bridge.user?.info()).resolves.toEqual({});
  });

  test("storage maps get and set onto the desk store under the shell prefix", async () => {
    const data = new Map<string, unknown>();
    const { bridge, calls } = setup({
      "store.get": ({ key }) => (data.has(key) ? { value: data.get(key) } : {}),
      "store.set": ({ key, value }) => {
        data.set(key, value);
        return {};
      },
    });
    const layout = { desktop: 2, drawer: ["notes"] };
    await bridge.storage.set("layout", layout);
    expect(calls()).toEqual([
      { method: "store.set", params: { key: "shell.layout", value: layout } },
    ]);
    await expect(bridge.storage.get("layout")).resolves.toEqual(layout);
    expect(calls()[1]).toEqual({ method: "store.get", params: { key: "shell.layout" } });
    await expect(bridge.storage.get("never")).resolves.toBeUndefined();
  });

  test("perm.request maps mic and fs.read scopes and refuses the rest without a call", async () => {
    const { bridge, calls } = setup({
      "perm.request": ({ permission }) => ({ granted: permission.permission === "audio:capture" }),
    });
    await expect(bridge.perm.request("mic")).resolves.toBe(true);
    await expect(bridge.perm.request("fs.read:~/Documents")).resolves.toBe(false);
    expect(calls().map((c) => c.method)).toEqual(["perm.request", "perm.request"]);
    const [mic, documents] = calls().map((c) => c.params as Record<string, unknown>);
    expect(mic).toEqual({
      permission: { permission: "audio:capture" },
      reason: expect.any(String),
    });
    expect(documents).toEqual({
      permission: { permission: "fs:read", paths: ["~/Documents/**"] },
      reason: expect.any(String),
    });

    await expect(bridge.perm.request("calendar")).resolves.toBe(false);
    await expect(bridge.perm.request("mail")).resolves.toBe(false);
    expect(calls()).toHaveLength(2);
  });

  test("brain.say collects its turn's deltas into one reply", async () => {
    const { stub, bridge, calls, listening } = setup({ "brain.say": () => ({ turnId: "t7" }) });
    // The bridge's own listeners (the microphone's) stay; the turn's must go.
    const before = listening();
    const reply = bridge.brain.say("hello?");
    await tick();
    stub.emit(turn("t7", "started"));
    stub.emit(turn("t7", "delta", "hel"));
    stub.emit(turn("t8", "delta", "nope"));
    stub.emit(turn("t7", "delta", "lo"));
    stub.emit(turn("t7", "completed"));
    const answer = await reply;
    expect(answer).toEqual({ text: "hello" });
    expect(answer).not.toHaveProperty("words");
    expect(calls()).toEqual([{ method: "brain.say", params: { text: "hello?", scope: SCOPE } }]);
    expect(listening()).toBe(before);
  });

  test("deltas_reach_the_runtime_as_they_arrive", async () => {
    const { stub, bridge, calls } = setup({
      "brain.say": () => ({ turnId: "t7" }),
      "brain.stop": () => ({ stopped: true }),
    });
    const heard: string[] = [];
    const reply = bridge.brain.say("hello?", undefined, undefined, {
      started: (id) => heard.push(`started ${id}`),
      answer: (soFar) => heard.push(soFar),
      needs: (id, waiting) => heard.push(`${id} ${waiting ? "waits" : "answered"}`),
    });
    await tick();
    stub.emit(turn("t7", "delta", "hel"));
    stub.emit(turn("t8", "delta", "nope"));
    // An approval of this turn waits for the person; another turn's is not this card's.
    const approval = { caller: "agent:eris", action: "fs.write", target: "/tmp/a" };
    stub.emit({
      event: "perm.approval",
      data: { ...approval, approvalId: "a1", task: "t7" },
    } as BridgeEvent);
    stub.emit({
      event: "perm.approval",
      data: { ...approval, approvalId: "a2", task: "t8" },
    } as BridgeEvent);
    stub.emit({ event: "perm.settled", data: { kind: "approval", id: "a1" } });
    // One asked every time offers no task answer, yet names its turn (ADR 0923).
    stub.emit({
      event: "perm.approval",
      data: { ...approval, approvalId: "a3", turn: "t7" },
    } as BridgeEvent);
    stub.emit({ event: "perm.approval.done", data: { approvalId: "a3", ok: true } } as BridgeEvent);
    stub.emit(turn("t7", "delta", "lo"));
    await expect(bridge.brain.stop?.("t7")).resolves.toBe(true);
    stub.emit(turn("t7", "completed"));
    await expect(reply).resolves.toEqual({ text: "hello" });
    expect(heard).toEqual([
      "started t7",
      "hel",
      "a1 waits",
      "a1 answered",
      "a3 waits",
      "a3 answered",
      "hello",
    ]);
    expect(calls().at(-1)).toEqual({
      method: "brain.stop",
      params: { turnId: "t7", scope: SCOPE },
    });
  });

  test("her line is read while the person says it (ADR 0800)", async () => {
    const { stub, bridge, calls } = setup({ "brain.foresee": () => ({ asked: true }) });
    const heard: Array<[string, number | undefined]> = [];
    const off = bridge.foresee?.onForeseen((text, finished) => heard.push([text, finished]));
    await expect(bridge.foresee?.ask("mute the sound")).resolves.toBe(true);
    expect(calls()).toEqual([{ method: "brain.foresee", params: { text: "mute the sound" } }]);
    stub.emit({ event: "brain.foreseen", data: { text: "mute the sound", finished: 0.94 } });
    stub.emit({ event: "brain.foreseen", data: { text: "and" } });
    off?.();
    stub.emit({ event: "brain.foreseen", data: { text: "late", finished: 0.1 } });
    expect(heard).toEqual([
      ["mute the sound", 0.94],
      ["and", undefined],
    ]);
  });

  test("a line that begins says no words, and a core that refuses it is no error (ADR 0982)", async () => {
    let old = false;
    const { bridge, calls } = setup({
      "brain.foresee": () => {
        if (old) throw new Error("text is missing");
        return { asked: false };
      },
    });
    expect(bridge.foresee?.begin()).toBeUndefined();
    old = true;
    expect(bridge.foresee?.begin()).toBeUndefined();
    // A refusal nobody took would fail the run here.
    await tick();
    const begins = { method: "brain.foresee", params: {} };
    expect(calls()).toEqual([begins, begins]);
  });

  test("brain.say sends the desk the person sees with the line (ADR 0109)", async () => {
    const { stub, bridge, calls } = setup({ "brain.say": () => ({ turnId: "t7" }) });
    const desk = {
      screen: { w: 1440, h: 900 },
      windows: [
        {
          id: "w1",
          x: 760,
          y: 40,
          w: 640,
          h: 800,
          focused: true,
          panes: [{ view: "app:endue.git", app: "endue.git", title: "Git" }],
        },
      ],
    };
    const reply = bridge.brain.say("what changed?", undefined, desk);
    await tick();
    stub.emit(turn("t7", "completed"));
    await reply;
    expect(calls()).toEqual([
      { method: "brain.say", params: { text: "what changed?", desk, scope: SCOPE } },
    ]);
  });

  test("brain.say sends what the person attached with the line (ED-12)", async () => {
    const { stub, bridge, calls } = setup({ "brain.say": () => ({ turnId: "t7" }) });
    const attachments = [
      { path: "~/Documents/notes.md" },
      { name: "pasted.png", mediaType: "image/png", data: "iVBORw0KGgo=" },
    ];
    const reply = bridge.brain.say("look", undefined, undefined, undefined, attachments);
    await tick();
    stub.emit(turn("t7", "completed"));
    await reply;
    expect(calls()).toEqual([
      { method: "brain.say", params: { text: "look", attachments, scope: SCOPE } },
    ]);
  });

  test("brain.say names the turn a line follows (ADR 0779)", async () => {
    const { stub, bridge, calls } = setup({ "brain.say": () => ({ turnId: "t8" }) });
    const reply = bridge.brain.say("then send it", undefined, undefined, { after: "t7" });
    await tick();
    stub.emit(turn("t8", "completed"));
    await reply;
    expect(calls()).toEqual([
      { method: "brain.say", params: { text: "then send it", after: "t7", scope: SCOPE } },
    ]);
  });

  test("brain.say marks a line said aloud, and only that one (ADR 0881)", async () => {
    const { stub, bridge, calls } = setup({ "brain.say": () => ({ turnId: "t9" }) });
    for (const spoken of [true, false, undefined]) {
      const reply = bridge.brain.say("내일 일정", undefined, undefined, { spoken });
      await tick();
      stub.emit(turn("t9", "completed"));
      await reply;
    }
    expect(calls()).toEqual([
      { method: "brain.say", params: { text: "내일 일정", spoken: true, scope: SCOPE } },
      { method: "brain.say", params: { text: "내일 일정", scope: SCOPE } },
      { method: "brain.say", params: { text: "내일 일정", scope: SCOPE } },
    ]);
  });

  test("brain.say keeps its turn's events that arrive before the call answers", async () => {
    let emit: (event: BridgeEvent) => void = () => undefined;
    const { stub, bridge } = setup({
      // The core's events and its answer travel apart: the whole turn can come first.
      "brain.say": () => {
        for (const kind of ["started", "delta", "completed"] as const)
          emit(turn("t7", kind, kind === "delta" ? "early" : undefined));
        emit(turn("t6", "delta", "an older turn"));
        return { turnId: "t7" };
      },
    });
    emit = (event) => stub.emit(event);
    await expect(bridge.brain.say("hello?")).resolves.toEqual({ text: "early" });
  });

  test("brain.say waits through offline and answers the error sentence when the turn fails", async () => {
    const { stub, bridge, listening } = setup({ "brain.say": () => ({ turnId: "t7" }) });
    const before = listening();
    let settled = false;
    const reply = bridge.brain.say("hello?").finally(() => {
      settled = true;
    });
    await tick();
    stub.emit(turn("t7", "offline", "I can't reach endue right now."));
    stub.emit(turn("t7", "online"));
    await tick();
    expect(settled).toBe(false);
    stub.emit(turn("t7", "error", READ_ONLY));
    await expect(reply).resolves.toEqual({ text: READ_ONLY });
    expect(listening()).toBe(before);

    // A refused call rejects as the bridge answered it.
    const refused = setup();
    const idle = refused.listening();
    await expect(refused.bridge.brain.say("hello?")).rejects.toMatchObject({ code: "unsupported" });
    expect(refused.listening()).toBe(idle);
  });

  test("an_error_carries_its_reason", async () => {
    const { stub, bridge } = setup({ "brain.say": () => ({ turnId: "t9" }) });
    const reply = bridge.brain.say("hello?");
    await tick();
    stub.emit({
      event: "brain.turn",
      data: { turnId: "t9", kind: "error", text: "No brain.", reason: "no_brain" },
    });
    await expect(reply).resolves.toEqual({ text: "No brain.", reason: "no_brain" });
  });

  test("brain.say hands each of Eris's errands to onStep as it happens (ADR 0089)", async () => {
    const { stub, bridge } = setup({ "brain.say": () => ({ turnId: "t7" }) });
    const steps: unknown[] = [];
    const reply = bridge.brain.say("check my mail", (step) => steps.push(step));
    await tick();
    const tool = { callId: "c1", command: "endue.mail.latest", provider: "endue.mail" };
    stub.emit(turn("t7", "started"));
    stub.emit({
      event: "brain.turn",
      data: { turnId: "t7", kind: "tool", tool: { ...tool, title: "Latest mail" } },
    });
    stub.emit({ event: "brain.turn", data: { turnId: "t8", kind: "tool", tool } });
    // Where the answer lies in its window and one line of it ride the result (ADR 0760).
    const region = { x: 12.5, y: 146.5, width: 324.5, height: 27.5, kind: "read" as const };
    const focus = { regions: [region] };
    const shown = { ok: true, focus, gist: "2 new messages" };
    stub.emit({
      event: "brain.turn",
      data: { turnId: "t7", kind: "tool-result", tool: { ...tool, ...shown } },
    });
    stub.emit(turn("t7", "delta", "Two new messages."));
    stub.emit(turn("t7", "completed"));
    await expect(reply).resolves.toEqual({ text: "Two new messages." });
    expect(steps).toEqual([
      { kind: "tool", ...tool, title: "Latest mail" },
      { kind: "tool-result", ...tool, ...shown },
    ]);
  });

  test("account.* runs under account:manage and never hands the runtime when the code expires", async () => {
    const page = "https://auth.endue.ai/realms/endue/device";
    const signIn = {
      userCode: "WDJB-MJHT",
      verificationUri: page,
      verificationUriComplete: `${page}?user_code=WDJB-MJHT`,
      expiresAt: "2026-11-05T09:15:00Z",
    };
    const { stub, bridge, calls } = setup({
      "account.status": () => ({ state: "signed-out" }),
      "account.signIn": () => ({ state: "signing-in", signIn }),
      "account.signOut": () => ({ state: "signed-out" }),
    });
    const account = bridge.account;
    if (!account) throw new Error("the app's shell bridge serves the account");
    await expect(account.status()).resolves.toEqual({ state: "signed-out" });
    await expect(account.signIn()).resolves.toEqual({
      state: "signing-in",
      signIn: {
        userCode: "WDJB-MJHT",
        verificationUri: page,
        verificationUriComplete: `${page}?user_code=WDJB-MJHT`,
      },
    });
    await account.signOut();
    const scope = { scope: { permission: "account:manage" } };
    expect(calls()).toEqual(
      ["account.status", "account.signIn", "account.signOut"].map((method) => ({
        method,
        params: scope,
      })),
    );
    const heard: unknown[] = [];
    const off = account.onChange((status) => heard.push(status));
    stub.emit({ event: "account.changed", data: { state: "signed-in" } });
    off();
    stub.emit({ event: "account.changed", data: { state: "signed-out" } });
    expect(heard).toEqual([{ state: "signed-in" }]);
  });

  test("Create account asks for the sign-up page; the profile and the problem's reason come through (ADR 0111)", async () => {
    const page = "https://auth.endue.ai/realms/endue/device?user_code=WDJB-MJHT&prompt=create";
    const profile = { displayName: "Ada Lovelace", email: "ada@example.com" };
    const { stub, bridge, calls } = setup({
      "account.signIn": () => ({
        state: "signing-in",
        signIn: {
          userCode: "WDJB-MJHT",
          verificationUri: "https://auth.endue.ai/realms/endue/device",
          verificationUriComplete: page,
          screen: "sign-up",
          expiresAt: "2026-11-05T09:15:00Z",
        },
      }),
    });
    const account = bridge.account;
    if (!account) throw new Error("the app's shell bridge serves the account");
    const started = await account.signIn("sign-up");
    expect(started.signIn).toMatchObject({ screen: "sign-up", verificationUriComplete: page });
    expect(calls()).toEqual([
      {
        method: "account.signIn",
        params: { scope: { permission: "account:manage" }, screen: "sign-up" },
      },
    ]);
    const heard: unknown[] = [];
    account.onChange((status) => heard.push(status));
    stub.emit({ event: "account.changed", data: { state: "signed-in", profile } });
    const problem = "endue would not renew this desk's session. You stay signed in for now.";
    stub.emit({
      event: "account.changed",
      data: { state: "signed-in", profile, problem, reason: "rejected" },
    });
    expect(heard).toEqual([
      { state: "signed-in", profile },
      { state: "signed-in", profile, problem, reason: "rejected" },
    ]);
  });

  test("agents.* runs under agents:manage and hands the shell each run step and import", async () => {
    const run = {
      runId: "run-1",
      agent: "claude",
      caller: "desk",
      prompt: "Run the tests",
      cwd: "/home/person/work/app",
      access: "read-only",
      state: "running",
      startedAt: "2026-11-05T09:00:00Z",
      text: "",
      tools: 0,
    } as const;
    const session = {
      id: "5b1c2d3e-0f1a-4b2c-9d3e-4f5a6b7c8d9e",
      agent: "claude",
      title: "Fix the flaky upload test",
      updatedAt: "2026-11-04T11:30:00Z",
      archived: false,
      imported: false,
      size: 48213,
    } as const;
    const { stub, bridge, calls } = setup({
      "agents.list": () => ({ agents: [] }),
      "agents.sessions": () => ({ sessions: [session], total: 1 }),
      "agents.transcript": () => ({ session, messages: [], truncated: false }),
      "agents.import": () => ({ imported: 1, unchanged: 0, failed: 0 }),
      "agents.ask": () => ({ run }),
      "agents.runs": () => ({ runs: [run] }),
      "agents.stop": () => ({ run: { ...run, state: "stopped" } }),
    });
    const local = bridge.localAgents;
    if (!local) throw new Error("the app's shell bridge serves the local agents");
    await expect(local.list()).resolves.toEqual([]);
    await local.sessions("codex", { from: "archive", limit: 5 });
    await local.transcript("claude", session.id);
    await local.import("codex", "archive");
    await expect(local.ask({ agent: "claude", prompt: "Run the tests" })).resolves.toEqual(run);
    await expect(local.runs("claude")).resolves.toEqual([run]);
    await expect(local.stop("run-1")).resolves.toMatchObject({ state: "stopped" });
    const scope = { permission: "agents:manage" };
    expect(calls()).toEqual([
      { method: "agents.list", params: { scope } },
      { method: "agents.sessions", params: { agent: "codex", from: "archive", limit: 5, scope } },
      { method: "agents.transcript", params: { agent: "claude", sessionId: session.id, scope } },
      { method: "agents.import", params: { agent: "codex", from: "archive", scope } },
      { method: "agents.ask", params: { agent: "claude", prompt: "Run the tests", scope } },
      { method: "agents.runs", params: { agent: "claude", scope } },
      { method: "agents.stop", params: { runId: "run-1", scope } },
    ]);
    const heard: unknown[] = [];
    const off = local.onEvent((event) => heard.push(event));
    stub.emit({
      event: "agents.run",
      data: { runId: "run-1", agent: "claude", kind: "tool", tool: "Bash" },
    });
    stub.emit({ event: "agents.changed", data: { agent: "codex" } });
    stub.emit({ event: "account.changed", data: { state: "signed-in" } });
    off();
    expect(heard).toEqual([
      { kind: "run", data: { runId: "run-1", agent: "claude", kind: "tool", tool: "Bash" } },
      { kind: "changed", agent: "codex" },
    ]);
  });

  test("brain.status maps brain.status with the brain the desk chose and a local fallback", async () => {
    let status: BrainStatusResult = { mode: "cloud", credits: 12, brain: "endue" };
    const { bridge, calls } = setup({ "brain.status": () => status });
    await expect(bridge.brain.status()).resolves.toEqual({
      mode: "cloud",
      credits: 12,
      brain: "endue",
    });
    status = { mode: "cloud" };
    await expect(bridge.brain.status()).resolves.toEqual({ mode: "cloud", credits: 0 });
    status = { mode: "local", model: "llama3.2", brain: "echo", fallback: true };
    await expect(bridge.brain.status()).resolves.toEqual(status);
    status = { mode: "offline", brain: "local" };
    await expect(bridge.brain.status()).resolves.toEqual(status);
    expect(calls()).toEqual(Array(4).fill({ method: "brain.status", params: { scope: SCOPE } }));
  });

  test("brain.use sets the runtime's brain.use setting and answers brain.status (ADR 0094)", async () => {
    let chosen: unknown;
    const { bridge, calls } = setup({
      "settings.set": ({ value }) => {
        chosen = value;
        return {};
      },
      "brain.status": () =>
        chosen === "local"
          ? { mode: "local", model: "llama3.2", brain: "local" }
          : { mode: "offline", brain: "endue" },
    });
    await expect(bridge.brain.use("local")).resolves.toEqual({
      mode: "local",
      model: "llama3.2",
      brain: "local",
    });
    expect(calls()).toEqual([
      { method: "settings.set", params: { key: "brain.use", value: "local" } },
      { method: "brain.status", params: { scope: SCOPE } },
    ]);
  });

  test("audio.levels is nine silent bands for both voices", () => {
    const { bridge, calls } = setup();
    const levels = bridge.audio.levels();
    expect(levels).not.toBeInstanceOf(Promise);
    expect(levels).toEqual({ user: Array(9).fill(0), eris: Array(9).fill(0) });
    expect(calls()).toEqual([]);
  });

  test("the directory methods pass their queries through under brain:converse", async () => {
    const page = { total: 0, page: 2, limit: 5, hasNextPage: false };
    const list = { items: [], pagination: page };
    const card = {
      agentId: "ag_1",
      name: "Mira",
      enabled: true,
      skills: [],
      capabilities: { streaming: true, maxConcurrentTasks: 2 },
    };
    const spaces = { items: [] };
    const tasks = { items: [], pagination: { ...page, page: 1 } };
    const { bridge, calls } = setup({
      "brain.agents.list": () => list,
      "brain.agents.card": () => card,
      "brain.spaces.list": () => spaces,
      "brain.tasks.list": () => tasks,
    });
    const query = { spaceId: "sp_home", status: "inactive", page: 2, limit: 5 } as const;
    await expect(bridge.agents.list(query)).resolves.toEqual(list);
    await expect(bridge.agents.list()).resolves.toEqual(list);
    await expect(bridge.agents.card("ag_1")).resolves.toEqual(card);
    await expect(bridge.spaces.list()).resolves.toEqual(spaces);
    await expect(bridge.a2a.tasks({ targetAgentId: "ag_1", status: "working" })).resolves.toEqual(
      tasks,
    );
    expect(calls()).toEqual([
      { method: "brain.agents.list", params: { ...query, scope: SCOPE } },
      { method: "brain.agents.list", params: { scope: SCOPE } },
      { method: "brain.agents.card", params: { agentId: "ag_1", scope: SCOPE } },
      { method: "brain.spaces.list", params: { scope: SCOPE } },
      {
        method: "brain.tasks.list",
        params: { targetAgentId: "ag_1", status: "working", scope: SCOPE },
      },
    ]);
  });
});
