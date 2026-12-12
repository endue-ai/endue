// A terminal an agent opens runs within its grants, and an agent types only into one it opened
// (ADR 0693): its new, split, restart and run name its invocation in proc.spawn, so the core
// confines the program to it; endue.terminal.send from an agent goes only to such a session.
import { describe, expect, it } from "vitest";
import { type Mounted, mount } from "./harness";

let next = 0;

/** Invoke one of the terminal's commands as `caller` would through the core; its cmd.answer. */
async function invoke(
  { host, settle }: Mounted,
  id: string,
  args: Record<string, unknown>,
  caller: string,
  extra: { onBehalfOf?: string; approved?: true } = {},
) {
  next += 1;
  const invocationId = `i-${next}`;
  host.emit({ event: "cmd.invoked", data: { id, invocationId, caller, args, ...extra } });
  await settle();
  return { invocationId, answer: answerOf({ host } as Mounted, invocationId) };
}

/** The app's cmd.answer for `invocationId`, once it answered. */
const answerOf = ({ host }: Mounted, invocationId: string) =>
  host.calls
    .filter((call) => call.method === "cmd.answer")
    .map((call) => call.params as { invocationId: string; result?: unknown; error?: unknown })
    .find((params) => params.invocationId === invocationId);

const spawns = (mounted: Mounted) =>
  mounted.params("proc.spawn").map((p) => (p as { invocationId?: string }).invocationId);
const writes = (mounted: Mounted) =>
  mounted.params("proc.write").map((p) => (p as { procId: string; data: string }).data);

describe("a terminal an agent opens (ADR 0693)", () => {
  it("starts for the agent's invocation, so the core confines it; the person's does not", async () => {
    const mounted = await mount();
    const { invocationId, answer } = await invoke(mounted, "endue.terminal.new", {}, "agent:eris");
    expect(answer).toMatchObject({ result: "t-2" });
    // The first terminal (t-1) is the person's, opened when the app started.
    expect(spawns(mounted)).toEqual([undefined, invocationId]);
    await mounted.host.command("endue.terminal.new");
    await mounted.settle();
    expect(spawns(mounted).at(-1)).toBeUndefined();
  });

  it("starts a split for the agent's invocation, and one made on its behalf for that agent", async () => {
    const mounted = await mount();
    const split = await invoke(
      mounted,
      "endue.terminal.split",
      { direction: "right" },
      "agent:eris",
    );
    const opened = await invoke(mounted, "endue.terminal.new", {}, "endue.notes", {
      onBehalfOf: "agent:eris",
    });
    expect(spawns(mounted)).toEqual([undefined, split.invocationId, opened.invocationId]);
    const typed = await invoke(
      mounted,
      "endue.terminal.send",
      { session: "t-3", text: "ls" },
      "agent:eris",
    );
    expect(typed.answer).not.toHaveProperty("error");
  });

  it("restarts a running program for the agent once it ended, within the agent's call", async () => {
    const mounted = await mount();
    const going = invoke(
      mounted,
      "endue.terminal.restart",
      { session: "t-1", force: true },
      "agent:eris",
    );
    await mounted.settle();
    expect(mounted.params("proc.kill")).toMatchObject([{ procId: "p1", signal: "term" }]);
    mounted.host.emit({ event: "proc.exit", data: { procId: "p1", code: 0 } });
    const { invocationId } = await going;
    await mounted.settle();
    expect(spawns(mounted)).toEqual([undefined, invocationId]);
    expect(answerOf(mounted, invocationId)).toMatchObject({ invocationId });
    expect(answerOf(mounted, invocationId)).not.toHaveProperty("error");
    const typed = await invoke(mounted, "endue.terminal.send", { text: "ls" }, "agent:eris");
    expect(typed.answer).not.toHaveProperty("error");
  });

  it("does not start the program again for the agent once its call has given up", async () => {
    const mounted = await mount({ restartMs: 20 });
    const { invocationId } = await invoke(
      mounted,
      "endue.terminal.restart",
      { session: "t-1", force: true },
      "agent:eris",
    );
    await new Promise((done) => setTimeout(done, 40));
    await mounted.settle();
    expect(answerOf(mounted, invocationId)).toMatchObject({
      error: { message: expect.stringContaining("did not end") },
    });
    // The program ends later: it is not started again, for the agent or the person.
    mounted.host.emit({ event: "proc.exit", data: { procId: "p1", code: 0 } });
    await mounted.settle();
    expect(spawns(mounted)).toEqual([undefined]);
  });
});

describe("an agent typing into a terminal (ADR 0693)", () => {
  it("is refused, with the reason, in the person's own terminal", async () => {
    const mounted = await mount();
    const { answer } = await invoke(
      mounted,
      "endue.terminal.send",
      { session: "t-1", text: "rm -rf build" },
      "agent:eris",
    );
    expect(answer).toMatchObject({
      error: { message: expect.stringMatching(/did not open.*endue\.terminal\.new/su) },
    });
    expect(writes(mounted)).toEqual([]);
  });

  it("types into the terminal the agent opened", async () => {
    const mounted = await mount();
    await invoke(mounted, "endue.terminal.new", {}, "agent:eris");
    const { answer } = await invoke(
      mounted,
      "endue.terminal.send",
      { session: "t-2", text: "git status" },
      "agent:eris",
    );
    expect(answer).toMatchObject({ result: { session: "t-2" } });
    expect(writes(mounted)).toEqual(["git status\r"]);
  });

  it("is refused in another agent's terminal, and for an MCP server in any", async () => {
    const mounted = await mount();
    await invoke(mounted, "endue.terminal.new", {}, "agent:eris");
    const other = await invoke(
      mounted,
      "endue.terminal.send",
      { session: "t-2", text: "ls" },
      "agent:helper",
    );
    expect(other.answer).toHaveProperty("error");
    const mcp = await invoke(mounted, "endue.terminal.new", {}, "mcp:tools");
    expect(mcp.answer).toMatchObject({ result: "t-3" });
    const typed = await invoke(
      mounted,
      "endue.terminal.send",
      { session: "t-3", text: "ls" },
      "mcp:tools",
    );
    expect(typed.answer).toHaveProperty("error");
    expect(writes(mounted)).toEqual([]);
  });

  it("is refused once the person restarted the agent's terminal as theirs", async () => {
    const mounted = await mount();
    await invoke(mounted, "endue.terminal.new", {}, "agent:eris");
    mounted.host.emit({ event: "proc.exit", data: { procId: "p2", code: 0 } });
    await mounted.settle();
    // The person presses Enter on the ended terminal: their shell starts in it.
    mounted.app.input("t-2", "\r");
    await mounted.settle();
    expect(spawns(mounted).at(-1)).toBeUndefined();
    const { answer } = await invoke(
      mounted,
      "endue.terminal.send",
      { session: "t-2", text: "ls" },
      "agent:eris",
    );
    expect(answer).toHaveProperty("error");
  });

  it("leaves what the person and the desk type unchanged (ADR 0590)", async () => {
    const mounted = await mount();
    await mounted.host.command("endue.terminal.send", { session: "t-1", text: "ls" });
    const { answer } = await invoke(
      mounted,
      "endue.terminal.send",
      { session: "t-1", text: "pwd" },
      "endue.ports",
    );
    expect(answer).not.toHaveProperty("error");
    expect(writes(mounted)).toEqual(["ls\r", "pwd\r"]);
  });
});
