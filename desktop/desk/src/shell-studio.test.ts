import { BridgeClient, browserStub, type StubHandlers } from "@endue-ai/bridge";
import { describe, expect, test } from "vitest";
import { studioShell } from "./shell-studio";

const STUDIO = { permission: "studio:manage" };

function setup(handlers: StubHandlers = {}) {
  const stub = browserStub(handlers);
  const client = new BridgeClient({
    name: "test",
    call: (request, caller) => stub.call(request, caller),
    onEvent: (listener) => stub.onEvent(listener),
  });
  const calls = () => stub.calls.map(({ method, params }) => ({ method, params }));
  return { studio: studioShell(client), calls };
}

const at = "2026-11-01T09:00:00Z";

describe("studio for the shell (ADR 0129)", () => {
  test("every read goes to studio.* under studio:manage", async () => {
    const { studio, calls } = setup({
      "studio.agents.list": () => ({
        agents: [
          {
            id: "ag_1",
            slug: "miso",
            name: "Miso",
            status: "active",
            createdAt: at,
            updatedAt: at,
          },
        ],
      }),
      "studio.conversations.list": () => ({ conversations: [], total: 0, hasMore: false }),
      "studio.agents.picture": ({ agentId }) => ({
        agentId,
        picture: "data:image/png;base64,AAAA",
        source: "photo",
      }),
      "studio.spaces.list": () => ({
        spaces: [
          {
            id: "sp_1",
            key: "launch",
            name: "Launch",
            status: "active",
            createdAt: at,
            updatedAt: at,
          },
        ],
      }),
      "studio.spaces.get": ({ spaceId }) => ({
        space: {
          id: spaceId,
          key: "launch",
          name: "Launch",
          status: "active",
          createdAt: at,
          updatedAt: at,
        },
        agents: [],
        work: [],
        results: [],
        rooms: [],
        problems: [],
      }),
    });
    expect((await studio.agents()).map((a) => a.name)).toEqual(["Miso"]);
    expect(await studio.conversations()).toEqual([]);
    // An agent's face comes from the core as a data: URL (ADR 0232).
    expect((await studio.picture?.("ag_1"))?.picture).toBe("data:image/png;base64,AAAA");
    expect((await studio.spaces()).map((s) => s.id)).toEqual(["sp_1"]);
    expect((await studio.space("sp_1")).space.name).toBe("Launch");
    expect(calls()).toEqual([
      { method: "studio.agents.list", params: { scope: STUDIO } },
      { method: "studio.conversations.list", params: { limit: 50, scope: STUDIO } },
      { method: "studio.agents.picture", params: { agentId: "ag_1", scope: STUDIO } },
      { method: "studio.spaces.list", params: { scope: STUDIO } },
      { method: "studio.spaces.get", params: { spaceId: "sp_1", scope: STUDIO } },
    ]);
  });

  test("only endue.ai's and endue.live's https pages open, through shell.open", async () => {
    const { studio, calls } = setup({ "shell.open": () => ({ opened: true }) });
    await studio.open("https://endue.ai/spaces/sp_1");
    await studio.open("https://endue.live/@miso");
    await expect(studio.open("https://elsewhere.example/x")).rejects.toThrow(/endue.ai/);
    await expect(studio.open("https://endue.ai.example/x")).rejects.toThrow(/endue.ai/);
    await expect(studio.open("https://endue.live.example/x")).rejects.toThrow(/endue.live/);
    const scope = { permission: "shell:open", schemes: ["https"] };
    expect(calls()).toEqual([
      { method: "shell.open", params: { target: "https://endue.ai/spaces/sp_1", scope } },
      { method: "shell.open", params: { target: "https://endue.live/@miso", scope } },
    ]);
  });

  test("an agent's conversation goes to studio.* and hears only its runs (ADR 0411)", async () => {
    const stub = browserStub({
      "studio.messages.list": () => ({ messages: [], hasMore: false }),
      "studio.chat.send": () => ({ conversationId: "cnv_1" }),
      "studio.chat.stop": () => ({ stopped: true }),
      "studio.chat.answer": () => ({ conversationId: "cnv_1" }),
      "studio.conversations.read": () => ({ previousReadAt: at }),
    });
    const client = new BridgeClient({
      name: "test",
      call: (request, caller) => stub.call(request, caller),
      onEvent: (listener) => stub.onEvent(listener),
    });
    const thread = studioShell(client).thread;
    if (!thread) throw new Error("no thread");
    const heard: string[] = [];
    const off = thread.onEvent((e) => heard.push(e.kind));
    await thread.messages("cnv_1", "msg_9");
    await thread.send({
      agentId: "ag_1",
      conversationId: "cnv_1",
      text: "Hi",
      messageId: "desk_12345678",
    });
    await thread.stop("cnv_1", "run_1");
    await thread.answer({
      agentId: "ag_1",
      conversationId: "cnv_1",
      correlationId: "call_1",
      selected: "approve",
      messageId: "desk_87654321",
    });
    expect((await thread.read("cnv_1")).previousReadAt).toBe(at);
    stub.emit({ event: "studio.chat.event", data: { conversationId: "cnv_1", kind: "started" } });
    stub.emit({ event: "brain.status", data: { state: "ready" } } as never);
    off();
    stub.emit({ event: "studio.chat.event", data: { conversationId: "cnv_1", kind: "delta" } });
    expect(heard).toEqual(["started"]);
    expect(stub.calls.map(({ method, params }) => ({ method, params }))).toEqual([
      {
        method: "studio.messages.list",
        params: { conversationId: "cnv_1", before: "msg_9", limit: 30, scope: STUDIO },
      },
      {
        method: "studio.chat.send",
        params: {
          agentId: "ag_1",
          conversationId: "cnv_1",
          text: "Hi",
          messageId: "desk_12345678",
          scope: STUDIO,
        },
      },
      {
        method: "studio.chat.stop",
        params: { conversationId: "cnv_1", runId: "run_1", scope: STUDIO },
      },
      {
        method: "studio.chat.answer",
        params: {
          agentId: "ag_1",
          conversationId: "cnv_1",
          correlationId: "call_1",
          selected: "approve",
          messageId: "desk_87654321",
          scope: STUDIO,
        },
      },
      { method: "studio.conversations.read", params: { conversationId: "cnv_1", scope: STUDIO } },
    ]);
  });

  test("an agent's side reads its topics, a topic's threads and its routines (ADR 0411)", async () => {
    const stub = browserStub({
      "studio.topics.list": () => ({ topics: [{ id: "tp_1", name: "Launch", threadCount: 2 }] }),
      "studio.conversations.list": () => ({ conversations: [], total: 0, hasMore: false }),
      "studio.routines.list": () => ({ routines: [], total: 0 }),
    });
    const client = new BridgeClient({
      name: "test",
      call: (request, caller) => stub.call(request, caller),
      onEvent: (listener) => stub.onEvent(listener),
    });
    const side = studioShell(client).side;
    if (!side) throw new Error("no side");
    expect(await side.topics("ag_1")).toEqual([{ id: "tp_1", name: "Launch", threadCount: 2 }]);
    expect(await side.threads("ag_1", "tp_1")).toEqual([]);
    expect(await side.routines("ag_1")).toEqual({ routines: [], total: 0 });
    expect(stub.calls.map(({ method, params }) => ({ method, params }))).toEqual([
      { method: "studio.topics.list", params: { agentId: "ag_1", scope: STUDIO } },
      {
        method: "studio.conversations.list",
        params: { agentId: "ag_1", topicId: "tp_1", limit: 50, scope: STUDIO },
      },
      { method: "studio.routines.list", params: { agentId: "ag_1", limit: 50, scope: STUDIO } },
    ]);
  });

  test("an agent's side turns a routine on, runs it now and deletes it (ADR 0753)", async () => {
    const routine = {
      id: "rt_1",
      name: "Brief",
      enabled: false,
      trigger: { kind: "schedule" as const },
    };
    const { studio, calls } = setup({
      "studio.routines.update": () => ({ routine }),
      "studio.routines.run": () => ({ refused: "overlap" as const }),
      "studio.routines.remove": () => ({ removed: true }),
    });
    const side = studio.side;
    if (!side?.setRoutine || !side.runRoutine || !side.removeRoutine) throw new Error("no changes");
    expect(await side.setRoutine("rt_1", false)).toEqual(routine);
    expect(await side.runRoutine("rt_1")).toEqual({ refused: "overlap" });
    await side.removeRoutine("rt_1");
    expect(calls()).toEqual([
      {
        method: "studio.routines.update",
        params: { routineId: "rt_1", enabled: false, scope: STUDIO },
      },
      { method: "studio.routines.run", params: { routineId: "rt_1", scope: STUDIO } },
      { method: "studio.routines.remove", params: { routineId: "rt_1", scope: STUDIO } },
    ]);
  });

  test("the window's inspector changes an agent under studio:manage (ADR 0742)", async () => {
    const agent = {
      id: "ag_1",
      slug: "miso",
      name: "Miso",
      status: "active" as const,
      createdAt: at,
      updatedAt: at,
    };
    const { studio, calls } = setup({
      "studio.agents.update": () => ({ agent }),
      "studio.agents.prompt.update": ({ content }) => ({
        prompt: { rev: 2, content: content ?? "", source: "manual", createdAt: at },
      }),
      "studio.agents.models": () => ({ models: ["openai/gpt-5.1"] }),
      "studio.agents.setStatus": () => ({ agent }),
      "studio.agents.remove": ({ agentId }) => ({ agentId }),
    });
    const edit = studio.edit;
    if (!edit) throw new Error("no edits");
    expect(await edit.update("ag_1", { role: "Plans" })).toEqual(agent);
    expect((await edit.prompt("ag_1", { content: "Be brief." })).rev).toBe(2);
    expect(await edit.models("ag_1")).toEqual({ models: ["openai/gpt-5.1"] });
    await edit.status("ag_1", "inactive");
    await edit.remove("ag_1");
    expect(calls()).toEqual([
      { method: "studio.agents.update", params: { agentId: "ag_1", role: "Plans", scope: STUDIO } },
      {
        method: "studio.agents.prompt.update",
        params: { agentId: "ag_1", content: "Be brief.", scope: STUDIO },
      },
      { method: "studio.agents.models", params: { agentId: "ag_1", scope: STUDIO } },
      {
        method: "studio.agents.setStatus",
        params: { agentId: "ag_1", status: "inactive", scope: STUDIO },
      },
      { method: "studio.agents.remove", params: { agentId: "ag_1", scope: STUDIO } },
    ]);
  });

  test("the inspector reads and changes an agent's documents (ADR 0746)", async () => {
    const document = {
      id: "kd_1",
      title: "Office hours",
      state: "searchable" as const,
      enabled: true,
      archived: false,
      version: 1,
    };
    const { studio, calls } = setup({
      "studio.knowledge.list": () => ({ documents: [document] }),
      "studio.knowledge.add": () => ({ added: true }),
      "studio.knowledge.save": () => ({ saved: true }),
      "studio.knowledge.update": () => ({ document }),
      "studio.knowledge.remove": () => ({ removed: true }),
      "studio.knowledge.read": () => ({ title: "Office hours", content: "From 9." }),
    });
    const knowledge = studio.edit?.knowledge;
    if (!knowledge) throw new Error("no knowledge");
    expect(await knowledge.list("ag_1")).toEqual([document]);
    await knowledge.add("ag_1", "Office hours", "From 9.");
    await knowledge.save("ag_1", "kd_1", "Office hours", "From 10.", 1);
    await knowledge.update("ag_1", "kd_1", { enabled: false }, 2);
    await knowledge.remove("ag_1", "kd_1", 3);
    expect((await knowledge.read("ag_1", "kd_1", "kv_1")).content).toBe("From 9.");
    expect(calls().map((c) => c.method)).toEqual([
      "studio.knowledge.list",
      "studio.knowledge.add",
      "studio.knowledge.save",
      "studio.knowledge.update",
      "studio.knowledge.remove",
      "studio.knowledge.read",
    ]);
    expect(calls()[3]?.params).toEqual({
      agentId: "ag_1",
      documentId: "kd_1",
      enabled: false,
      version: 2,
      scope: STUDIO,
    });
  });

  test("a conversation's words are found and its messages pinned (ADR 0750)", async () => {
    const match = { messageId: "msg_2", snippet: "the dentist", spans: [{ start: 4, end: 11 }] };
    const pin = {
      messageId: "msg_2",
      role: "assistant" as const,
      text: "the dentist",
      pinnedAt: "2026-12-13T00:00:00Z",
      removed: false,
    };
    const { studio, calls } = setup({
      "studio.messages.find": () => ({ matches: [match], truncated: false }),
      "studio.messages.pin": ({ pinned }: { pinned: boolean }) =>
        pinned ? { pinnedAt: pin.pinnedAt } : {},
      "studio.messages.pins": () => ({ pins: [pin] }),
    });
    const thread = studio.thread;
    if (!thread?.find || !thread.pin || !thread.pins) throw new Error("no find or pins");
    expect(await thread.find("cnv_1", "dentist")).toEqual({ matches: [match], truncated: false });
    expect(await thread.pin("cnv_1", "msg_2", true)).toBe(pin.pinnedAt);
    expect(await thread.pin("cnv_1", "msg_2", false)).toBeUndefined();
    expect(await thread.pins("cnv_1")).toEqual([pin]);
    expect(calls().map((c) => c.method)).toEqual([
      "studio.messages.find",
      "studio.messages.pin",
      "studio.messages.pin",
      "studio.messages.pins",
    ]);
    expect(calls()[1]?.params).toEqual({
      conversationId: "cnv_1",
      messageId: "msg_2",
      pinned: true,
      scope: STUDIO,
    });
  });

  test("the / palette reads skill commands and renames a conversation (ADR 0752)", async () => {
    const command = { label: "/news", tool: "news__digest", skill: "News", confirms: false };
    const { studio, calls } = setup({
      "studio.skills.commands": () => ({ commands: [command] }),
      "studio.conversations.update": () => ({ updated: true }),
    });
    expect(await studio.thread?.commands?.("ag_1")).toEqual([command]);
    await studio.side?.update?.("cnv_1", { title: "Weekly review" });
    expect(calls()).toEqual([
      { method: "studio.skills.commands", params: { agentId: "ag_1", scope: STUDIO } },
      {
        method: "studio.conversations.update",
        params: { conversationId: "cnv_1", title: "Weekly review", scope: STUDIO },
      },
    ]);
  });

  test("a conversation is rewound from a message (ADR 0751)", async () => {
    const { studio, calls } = setup({ "studio.messages.rewind": () => ({ rewound: 3 }) });
    expect(await studio.thread?.rewind?.("cnv_1", "msg_7")).toBe(3);
    expect(calls()).toEqual([
      {
        method: "studio.messages.rewind",
        params: { conversationId: "cnv_1", messageId: "msg_7", scope: STUDIO },
      },
    ]);
  });

  test("the inspector reads an agent's files and sets its wallpaper (ADR 0748)", async () => {
    const file = { id: "art_1", name: "report.md", updatedAt: "2026-12-13T00:00:00Z" };
    const { studio, calls } = setup({
      "studio.outputs.list": () => ({ outputs: [file], more: true }),
      "studio.agents.wallpaper": () => ({
        theme: { wallpaper: { source: "builtin", id: "flow" } },
      }),
    });
    const sheet = studio.edit?.sheet;
    if (!sheet) throw new Error("no sheet");
    expect(await sheet.outputs("ag_1")).toEqual({ outputs: [file], more: true });
    await sheet.outputs("ag_1", 2);
    expect(await sheet.wallpaper("ag_1", "flow")).toEqual({
      wallpaper: { source: "builtin", id: "flow" },
    });
    await sheet.wallpaper("ag_1", null);
    expect(calls()).toEqual([
      { method: "studio.outputs.list", params: { agentId: "ag_1", scope: STUDIO } },
      { method: "studio.outputs.list", params: { agentId: "ag_1", page: 2, scope: STUDIO } },
      {
        method: "studio.agents.wallpaper",
        params: { agentId: "ag_1", wallpaper: "flow", scope: STUDIO },
      },
      {
        method: "studio.agents.wallpaper",
        params: { agentId: "ag_1", wallpaper: null, scope: STUDIO },
      },
    ]);
  });

  test("the inspector changes how requests reach an agent (ADR 0747)", async () => {
    const channel = { id: "cp_1", provider: "slack", name: "Acme", status: "inactive" as const };
    const key = { id: "key_1", name: "Back office", createdAt: "2026-12-13T00:00:00Z" };
    const endpoint = "https://api.endue.ai/api/public/v1/agents/ag_1/invoke";
    const { studio, calls } = setup({
      "studio.channels.update": () => ({ channel }),
      "studio.channels.remove": () => ({ removed: true }),
      "studio.keys.create": () => ({ key, secret: "sk_live_1", endpoint }),
      "studio.keys.revoke": () => ({ revoked: true }),
    });
    const reach = studio.edit?.reach;
    if (!reach) throw new Error("no reach");
    expect(await reach.channel("ag_1", "cp_1", false)).toEqual(channel);
    await reach.removeChannel("ag_1", "cp_1");
    expect(await reach.createKey("ag_1", "Back office", 30)).toEqual({
      key,
      secret: "sk_live_1",
      endpoint,
    });
    await reach.createKey("ag_1", "Forever");
    await reach.revokeKey("ag_1", "key_1");
    expect(calls()).toEqual([
      {
        method: "studio.channels.update",
        params: { agentId: "ag_1", pairingId: "cp_1", active: false, scope: STUDIO },
      },
      {
        method: "studio.channels.remove",
        params: { agentId: "ag_1", pairingId: "cp_1", scope: STUDIO },
      },
      {
        method: "studio.keys.create",
        params: { agentId: "ag_1", name: "Back office", expiresInDays: 30, scope: STUDIO },
      },
      { method: "studio.keys.create", params: { agentId: "ag_1", name: "Forever", scope: STUDIO } },
      { method: "studio.keys.revoke", params: { agentId: "ag_1", keyId: "key_1", scope: STUDIO } },
    ]);
  });

  test("the inspector changes an agent's connectors and devices (ADR 0745)", async () => {
    const connector = { id: "cbind_1", connectionId: "conn_1", enabled: true, name: "Gmail" };
    const device = { id: "dev_1", kind: "computer" as const, name: "MacBook", workspace: false };
    const { studio, calls } = setup({
      "studio.connectors.update": () => ({ connector }),
      "studio.connectors.remove": () => ({ removed: true }),
      "studio.connections.list": () => ({ connections: [{ id: "conn_1", name: "Gmail" }] }),
      "studio.connectors.add": () => ({ connector }),
      "studio.devices.default": () => ({ device: { ...device, isDefault: true } }),
      "studio.devices.remove": () => ({ removed: true }),
    });
    const resources = studio.edit?.resources;
    if (!resources) throw new Error("no resources");
    await resources.connector("ag_1", "cbind_1", false);
    await resources.removeConnector("ag_1", "cbind_1");
    expect(await resources.connections()).toEqual([{ id: "conn_1", name: "Gmail" }]);
    expect(await resources.addConnector("ag_1", "conn_1")).toEqual(connector);
    expect((await resources.defaultDevice("ag_1", "dev_1")).isDefault).toBe(true);
    await resources.removeDevice("ag_1", "dev_1");
    expect(calls().map((c) => c.method)).toEqual([
      "studio.connectors.update",
      "studio.connectors.remove",
      "studio.connections.list",
      "studio.connectors.add",
      "studio.devices.default",
      "studio.devices.remove",
    ]);
    expect(calls()[3]?.params).toEqual({ agentId: "ag_1", connectionId: "conn_1", scope: STUDIO });
    expect(calls()[4]?.params).toEqual({ agentId: "ag_1", deviceId: "dev_1", scope: STUDIO });
  });

  test("the inspector changes an agent's traits and skills (ADR 0744)", async () => {
    const skill = { id: "bind_1", skillId: "local_sk_1", name: "Mail triage", enabled: true };
    const { studio, calls } = setup({
      "studio.agents.trait": ({ key, enabled }) => ({ trait: { key, enabled } }),
      "studio.skills.update": () => ({ skill }),
      "studio.skills.remove": () => ({ removed: true }),
      "studio.skills.installed": () => ({ skills: [{ id: "sk_1", name: "Mail triage" }] }),
      "studio.skills.add": () => ({ skill }),
    });
    const abilities = studio.edit?.abilities;
    if (!abilities) throw new Error("no abilities");
    expect(await abilities.trait("ag_1", "autonomy", true)).toEqual({
      key: "autonomy",
      enabled: true,
    });
    await abilities.skill("ag_1", "bind_1", false);
    await abilities.removeSkill("ag_1", "bind_1");
    expect(await abilities.installed()).toEqual([{ id: "sk_1", name: "Mail triage" }]);
    expect(await abilities.addSkill("ag_1", "sk_1")).toEqual(skill);
    expect(calls()).toEqual([
      {
        method: "studio.agents.trait",
        params: { agentId: "ag_1", key: "autonomy", enabled: true, scope: STUDIO },
      },
      {
        method: "studio.skills.update",
        params: { agentId: "ag_1", bindingId: "bind_1", enabled: false, scope: STUDIO },
      },
      {
        method: "studio.skills.remove",
        params: { agentId: "ag_1", bindingId: "bind_1", scope: STUDIO },
      },
      { method: "studio.skills.installed", params: { scope: STUDIO } },
      { method: "studio.skills.add", params: { agentId: "ag_1", skillId: "sk_1", scope: STUDIO } },
    ]);
  });

  test("the inspector reads and changes an agent's memory (ADR 0743)", async () => {
    const memory = {
      id: "mem_1",
      category: "semantic" as const,
      text: "Likes tea.",
      key: "tea",
      scope: "agent" as const,
      pinned: false,
      archived: false,
    };
    const { studio, calls } = setup({
      "studio.memories.list": () => ({ memories: [memory], total: 1, hasMore: false }),
      "studio.memories.create": () => ({ memory }),
      "studio.memories.update": () => ({ memory }),
      "studio.memories.remove": () => ({ removed: true }),
      "studio.memories.transition": () => ({ memory }),
    });
    const memories = studio.edit?.memories;
    if (!memories) throw new Error("no memories");
    expect((await memories.list("ag_1", "tea")).memories).toEqual([memory]);
    await memories.create("ag_1", { category: "semantic", key: "tea", text: "Likes tea." });
    await memories.update("ag_1", "mem_1", { pinned: true });
    await memories.remove("ag_1", "mem_1");
    await memories.transition("ag_1", "mem_1", "done");
    expect(calls()).toEqual([
      {
        method: "studio.memories.list",
        params: { agentId: "ag_1", query: "tea", limit: 100, scope: STUDIO },
      },
      {
        method: "studio.memories.create",
        params: {
          agentId: "ag_1",
          category: "semantic",
          key: "tea",
          text: "Likes tea.",
          scope: STUDIO,
        },
      },
      {
        method: "studio.memories.update",
        params: { agentId: "ag_1", memoryId: "mem_1", pinned: true, scope: STUDIO },
      },
      {
        method: "studio.memories.remove",
        params: { agentId: "ag_1", memoryId: "mem_1", scope: STUDIO },
      },
      {
        method: "studio.memories.transition",
        params: { agentId: "ag_1", memoryId: "mem_1", status: "done", scope: STUDIO },
      },
    ]);
  });

  test("the side reads endue.ai's sections, makes a topic and pins a conversation (ADR 0741)", async () => {
    const { studio, calls } = setup({
      "studio.conversations.list": () => ({ conversations: [], total: 0, hasMore: false }),
      "studio.topics.create": ({ name }) => ({ topic: { id: "tp_2", name, threadCount: 0 } }),
      "studio.conversations.update": () => ({ updated: true }),
    });
    const side = studio.side;
    if (!side?.section || !side.createTopic || !side.update) throw new Error("no side edits");
    expect(await side.section("ag_1", "archived")).toEqual({
      conversations: [],
      total: 0,
      hasMore: false,
    });
    expect(await side.createTopic("ag_1", "Launch")).toEqual({
      id: "tp_2",
      name: "Launch",
      threadCount: 0,
    });
    await side.update("cnv_1", { pinned: true });
    await side.update("cnv_1", { archived: false });
    expect(calls()).toEqual([
      {
        method: "studio.conversations.list",
        params: { agentId: "ag_1", section: "archived", limit: 20, scope: STUDIO },
      },
      {
        method: "studio.topics.create",
        params: { agentId: "ag_1", name: "Launch", scope: STUDIO },
      },
      {
        method: "studio.conversations.update",
        params: { conversationId: "cnv_1", pinned: true, scope: STUDIO },
      },
      {
        method: "studio.conversations.update",
        params: { conversationId: "cnv_1", archived: false, scope: STUDIO },
      },
    ]);
  });
});
