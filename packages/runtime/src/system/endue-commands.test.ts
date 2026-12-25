import { expect, it, vi } from "vitest";
import type { CommandCaller, CommandSpec } from "../commands";
import type { ShellCtx } from "../shell/context";
import { ASK_ENDUE, defineEndueCommands } from "./endue-commands";
import { agentConversationPage, spaceConversationPage } from "./endue-ids";

function desk() {
  const defined = new Map<string, CommandSpec>();
  const reply = {
    agentId: "ag_cloud",
    spaceId: "sp_team",
    conversationId: "cnv_room",
    runId: "run_result",
    state: "done",
    text: "The outline is ready.",
  };
  const ask = vi.fn(async (_question: unknown) => reply);
  const ctx = {
    bridge: {
      studio: {
        agents: async () => [
          { id: "ag_cloud", name: "Cloud", status: "active", description: " Tips for daily life " },
          { id: "ag_quiet", name: "Quiet", status: "inactive", description: "" },
          { id: "ag_archived", name: "Archived", status: "archived" },
        ],
        spaces: async () => [{ id: "sp_team", name: "Team", frontAgentId: "ag_cloud" }],
        ask,
      },
    },
    runtime: {
      commands: {
        define: (id: string, spec: CommandSpec) => {
          defined.set(id, spec);
          return () => defined.delete(id);
        },
      },
    },
  } as unknown as ShellCtx;
  const off = defineEndueCommands(ctx);
  const run = async (id: string, args: unknown, from: CommandCaller = { caller: "agent:eris" }) => {
    const spec = defined.get(id);
    if (!spec) throw new Error(`Missing command ${id}.`);
    return spec.run(args, from);
  };
  return { defined, ask, reply, run, off };
}

it("finds eligible cloud targets and returns an exact reviewed reply to Eris", async () => {
  const { defined, ask, reply, run, off } = desk();
  expect(defined.get("desk.endue.agents")?.agent).toMatchObject({ readOnly: true });
  expect(defined.get("desk.endue.spaces")?.agent).toMatchObject({ readOnly: true });
  expect(defined.get(ASK_ENDUE)?.agent).toMatchObject({ irreversible: true });
  await expect(run("desk.endue.agents", {})).resolves.toEqual({
    agents: [
      { id: "ag_cloud", name: "Cloud", status: "active", description: "Tips for daily life" },
      { id: "ag_quiet", name: "Quiet", status: "inactive" },
    ],
  });
  await expect(run("desk.endue.spaces", {})).resolves.toEqual({
    spaces: [{ id: "sp_team", name: "Team", frontAgentId: "ag_cloud" }],
  });
  const request = { agentId: "ag_cloud", spaceId: "sp_team", question: "What is ready?" };
  await expect(run(ASK_ENDUE, request, { caller: "example.unrelated" })).rejects.toThrow(
    "Use the desk",
  );
  await expect(run(ASK_ENDUE, { ...request, agentId: "../another" })).rejects.toThrow(
    "exact agent",
  );
  expect(ask).not.toHaveBeenCalled();
  await expect(run(ASK_ENDUE, request)).resolves.toEqual({
    ...reply,
    conversationUrl: "https://endue.ai/spaces/sp_team/admin",
  });
  expect(ask).toHaveBeenCalledExactlyOnceWith({ ...request, viaEris: true });
  off();
  expect(defined.size).toBe(0);
});

it("marks only Eris's own question as hers", async () => {
  const { ask, run, off } = desk();
  const request = { agentId: "ag_cloud", question: "What is ready?" };
  await run(ASK_ENDUE, request, { caller: "agent:local-coder" });
  await run(ASK_ENDUE, request, {});
  await run(ASK_ENDUE, request);
  expect(ask.mock.calls.map(([asked]) => asked)).toEqual([
    request,
    request,
    { ...request, viaEris: true },
  ]);
  off();
});

it("links to the current web conversation and space Front Desk paths", () => {
  expect(agentConversationPage("ag_cloud", "cnv_room")).toBe(
    "https://endue.ai/agents/ag_cloud/conversations/cnv_room",
  );
  expect(spaceConversationPage("sp_team")).toBe("https://endue.ai/spaces/sp_team/admin");
});

it("the_ask_tells_eris_what_a_message_means", () => {
  const { defined, off } = desk();
  const said = String(defined.get(ASK_ENDUE)?.agent?.description);
  // Why a turn did not finish comes in `message`; a usage refusal holds for every agent.
  expect(said).toContain("message says why");
  expect(said).toContain("usage or credits ran out");
  expect(said).toContain("do not ask another agent");
  off();
});

it("titles its tools in the desk's language and says what a list found in one line", async () => {
  const { defined, run, off } = desk();
  const title = (id: string) => {
    const t = defined.get(id)?.title;
    return typeof t === "function" ? t() : t;
  };
  // A context without the desk's store reads English.
  expect(title("desk.endue.agents")).toBe("List endue AI agents");
  const agents = defined.get("desk.endue.agents");
  expect(agents?.gist?.(await run("desk.endue.agents", {}))).toBe("2 agents: Cloud, Quiet");
  expect(agents?.gist?.({ agents: [] })).toBe("No agents found");
  expect(agents?.gist?.({})).toBeUndefined();
  expect(defined.get("desk.endue.spaces")?.gist?.(await run("desk.endue.spaces", {}))).toBe(
    "1 spaces: Team",
  );
  off();
});

it("says its words in Korean on a Korean desk", async () => {
  const defined = new Map<string, CommandSpec>();
  const ctx = {
    store: { get: () => ({ lang: "ko" }) },
    bridge: { studio: { agents: async () => [], spaces: async () => [], ask: vi.fn() } },
    runtime: {
      commands: {
        define: (id: string, spec: CommandSpec) => {
          defined.set(id, spec);
          return () => defined.delete(id);
        },
      },
    },
  } as unknown as ShellCtx;
  const off = defineEndueCommands(ctx);
  const title = (id: string) => {
    const t = defined.get(id)?.title;
    return typeof t === "function" ? t() : t;
  };
  expect(title("desk.endue.agents")).toBe("endue AI 에이전트 목록 보기");
  expect(title(ASK_ENDUE)).toBe("endue AI 에이전트에게 묻기");
  const gist = defined.get("desk.endue.agents")?.gist;
  expect(gist?.({ agents: [{ name: "하드웨어" }, { name: " " }, { name: "해커" }] })).toBe(
    "에이전트 2개: 하드웨어, 해커",
  );
  off();
});
