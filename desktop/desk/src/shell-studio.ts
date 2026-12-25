// studio.* for the shell's agent bar and its endue windows (ADR 0129): the person's endue agents,
// their conversations, facets and faces, and the spaces they can open, called as the runtime under
// studio:manage, and an agent's conversation in its window (ADR 0411). The core holds the token; only
// endue.ai's and endue.live's own https pages are opened (ADR 0747).
import type { BridgeClient, ShellOpenPermission } from "@endue-ai/bridge";
import type { StudioShellBridge } from "@endue-ai/runtime";

import { communityClient } from "./shell-studio-community";
import { documentClient } from "./shell-studio-documents";
import { projectClient } from "./shell-studio-projects";

const STUDIO = { scope: { permission: "studio:manage" } } as const;
const OPEN: ShellOpenPermission = { permission: "shell:open", schemes: ["https"] };
/** The conversations read for presence: the most recently active ones. */
const CONVERSATIONS = 50;
/** The messages read at a time in an agent's window. */
const MESSAGES = 30;
/** The threads, and the routines, read at a time in an agent's side. */
const SIDE = 50;
/** The conversations read at a time in one section of the side, as endue.ai's sidebar reads them. */
const SECTION = 20;
/** The memories read at a time in an agent's Studio inspector. */
const MEMORIES = 100;
/** The only pages the shell opens: endue.ai's, and an agent's page on endue.live (ADR 0747). */
const PAGES = ["https://endue.ai/", "https://endue.live/"];

import { workClient } from "./shell-studio-work";

export function studioShell(core: BridgeClient): StudioShellBridge {
  return {
    agents: async () => (await core.call("studio.agents.list", STUDIO)).agents,
    conversations: async () =>
      (await core.call("studio.conversations.list", { limit: CONVERSATIONS, ...STUDIO }))
        .conversations,
    facets: (agentId) => core.call("studio.agents.facets", { agentId, ...STUDIO }),
    picture: (agentId) => core.call("studio.agents.picture", { agentId, ...STUDIO }),
    work: workClient(core),
    projects: projectClient(core),
    community: communityClient(core),
    documents: documentClient(core),
    spaces: async (archived) =>
      (await core.call("studio.spaces.list", { ...(archived && { archived }), ...STUDIO })).spaces,
    updateSpace: async (spaceId, expectedRevision, name, goal) =>
      (
        await core.call("studio.spaces.update", {
          spaceId,
          expectedRevision,
          name,
          goal,
          ...STUDIO,
        })
      ).space,
    setSpaceArchived: async (spaceId, archived) =>
      archived
        ? (await core.call("studio.spaces.archive", { spaceId, ...STUDIO })).space
        : (await core.call("studio.spaces.restore", { spaceId, ...STUDIO })).space,
    createSpace: async (draft) =>
      (await core.call("studio.spaces.create", { ...draft, ...STUDIO })).space,
    space: (spaceId) => core.call("studio.spaces.get", { spaceId, ...STUDIO }),
    ask: (question) => core.call("studio.chat.ask", { ...question, ...STUDIO }),
    thread: {
      messages: (conversationId, before) =>
        core.call("studio.messages.list", {
          conversationId,
          ...(before ? { before } : {}),
          limit: MESSAGES,
          ...STUDIO,
        }),
      send: (line) => core.call("studio.chat.send", { ...line, ...STUDIO }),
      answer: (reply) => core.call("studio.chat.answer", { ...reply, ...STUDIO }),
      async attach(conversationId, agentId) {
        await core.call("studio.chat.attach", { conversationId, agentId, ...STUDIO });
      },
      async stop(conversationId, runId) {
        await core.call("studio.chat.stop", { conversationId, runId, ...STUDIO });
      },
      read: (conversationId) =>
        core.call("studio.conversations.read", { conversationId, ...STUDIO }),
      find: (conversationId, query) =>
        core.call("studio.messages.find", { conversationId, query, ...STUDIO }),
      pin: async (conversationId, messageId, pinned) =>
        (await core.call("studio.messages.pin", { conversationId, messageId, pinned, ...STUDIO }))
          .pinnedAt,
      pins: async (conversationId) =>
        (await core.call("studio.messages.pins", { conversationId, ...STUDIO })).pins,
      commands: async (agentId) =>
        (await core.call("studio.skills.commands", { agentId, ...STUDIO })).commands,
      rewind: async (conversationId, messageId) =>
        (await core.call("studio.messages.rewind", { conversationId, messageId, ...STUDIO }))
          .rewound,
      models: (agentId) => core.call("studio.agents.models", { agentId, ...STUDIO }),
      approval: async (conversationId, approvalLevel) =>
        (
          await core.call("studio.conversations.approval", {
            conversationId,
            approvalLevel,
            ...STUDIO,
          })
        ).approvalLevel,
      onEvent: (listener) =>
        core.onEvent((event) => {
          if (event.event === "studio.chat.event") listener(event.data);
        }),
    },
    side: {
      topics: async (agentId) =>
        (await core.call("studio.topics.list", { agentId, ...STUDIO })).topics,
      threads: async (agentId, topicId) =>
        (await core.call("studio.conversations.list", { agentId, topicId, limit: SIDE, ...STUDIO }))
          .conversations,
      routines: (agentId) => core.call("studio.routines.list", { agentId, limit: SIDE, ...STUDIO }),
      section: (agentId, section) =>
        core.call("studio.conversations.list", { agentId, section, limit: SECTION, ...STUDIO }),
      createTopic: async (agentId, name) =>
        (await core.call("studio.topics.create", { agentId, name, ...STUDIO })).topic,
      async update(conversationId, change) {
        await core.call("studio.conversations.update", { conversationId, ...change, ...STUDIO });
      },
      setRoutine: async (routineId, enabled) =>
        (await core.call("studio.routines.update", { routineId, enabled, ...STUDIO })).routine,
      runRoutine: (routineId) => core.call("studio.routines.run", { routineId, ...STUDIO }),
      async removeRoutine(routineId) {
        await core.call("studio.routines.remove", { routineId, ...STUDIO });
      },
    },
    edit: {
      update: async (agentId, change) =>
        (await core.call("studio.agents.update", { agentId, ...change, ...STUDIO })).agent,
      prompt: async (agentId, change) =>
        (await core.call("studio.agents.prompt.update", { agentId, ...change, ...STUDIO })).prompt,
      models: (agentId) => core.call("studio.agents.models", { agentId, ...STUDIO }),
      status: async (agentId, status) =>
        (await core.call("studio.agents.setStatus", { agentId, status, ...STUDIO })).agent,
      async remove(agentId) {
        await core.call("studio.agents.remove", { agentId, ...STUDIO });
      },
      abilities: {
        trait: async (agentId, key, enabled) =>
          (await core.call("studio.agents.trait", { agentId, key, enabled, ...STUDIO })).trait,
        skill: async (agentId, bindingId, enabled) =>
          (await core.call("studio.skills.update", { agentId, bindingId, enabled, ...STUDIO }))
            .skill,
        async removeSkill(agentId, bindingId) {
          await core.call("studio.skills.remove", { agentId, bindingId, ...STUDIO });
        },
        installed: async () => (await core.call("studio.skills.installed", STUDIO)).skills,
        addSkill: async (agentId, skillId) =>
          (await core.call("studio.skills.add", { agentId, skillId, ...STUDIO })).skill,
      },
      resources: {
        connector: async (agentId, bindingId, enabled) =>
          (await core.call("studio.connectors.update", { agentId, bindingId, enabled, ...STUDIO }))
            .connector,
        async removeConnector(agentId, bindingId) {
          await core.call("studio.connectors.remove", { agentId, bindingId, ...STUDIO });
        },
        connections: async () => (await core.call("studio.connections.list", STUDIO)).connections,
        addConnector: async (agentId, connectionId) =>
          (await core.call("studio.connectors.add", { agentId, connectionId, ...STUDIO }))
            .connector,
        defaultDevice: async (agentId, deviceId) =>
          (await core.call("studio.devices.default", { agentId, deviceId, ...STUDIO })).device,
        async removeDevice(agentId, deviceId) {
          await core.call("studio.devices.remove", { agentId, deviceId, ...STUDIO });
        },
      },
      knowledge: {
        list: async (agentId) =>
          (await core.call("studio.knowledge.list", { agentId, ...STUDIO })).documents,
        async add(agentId, title, content) {
          await core.call("studio.knowledge.add", { agentId, title, content, ...STUDIO });
        },
        async save(agentId, documentId, title, content, version) {
          await core.call("studio.knowledge.save", {
            agentId,
            documentId,
            title,
            content,
            version,
            ...STUDIO,
          });
        },
        update: async (agentId, documentId, change, version) =>
          (
            await core.call("studio.knowledge.update", {
              agentId,
              documentId,
              ...change,
              version,
              ...STUDIO,
            })
          ).document,
        async remove(agentId, documentId, version) {
          await core.call("studio.knowledge.remove", { agentId, documentId, version, ...STUDIO });
        },
        read: (agentId, documentId, versionId) =>
          core.call("studio.knowledge.read", { agentId, documentId, versionId, ...STUDIO }),
      },
      sheet: {
        outputs: (agentId, page) =>
          core.call("studio.outputs.list", { agentId, ...(page ? { page } : {}), ...STUDIO }),
        wallpaper: async (agentId, wallpaper) =>
          (await core.call("studio.agents.wallpaper", { agentId, wallpaper, ...STUDIO })).theme,
      },
      reach: {
        channel: async (agentId, pairingId, active) =>
          (await core.call("studio.channels.update", { agentId, pairingId, active, ...STUDIO }))
            .channel,
        async removeChannel(agentId, pairingId) {
          await core.call("studio.channels.remove", { agentId, pairingId, ...STUDIO });
        },
        createKey: (agentId, name, expiresInDays) =>
          core.call("studio.keys.create", {
            agentId,
            name,
            ...(expiresInDays ? { expiresInDays } : {}),
            ...STUDIO,
          }),
        async revokeKey(agentId, keyId) {
          await core.call("studio.keys.revoke", { agentId, keyId, ...STUDIO });
        },
      },
      memories: {
        list: (agentId, query, page) =>
          core.call("studio.memories.list", {
            agentId,
            ...(query ? { query } : {}),
            ...(page ? { page } : {}),
            limit: MEMORIES,
            ...STUDIO,
          }),
        create: async (agentId, draft) =>
          (await core.call("studio.memories.create", { agentId, ...draft, ...STUDIO })).memory,
        update: async (agentId, memoryId, change) =>
          (await core.call("studio.memories.update", { agentId, memoryId, ...change, ...STUDIO }))
            .memory,
        async remove(agentId, memoryId) {
          await core.call("studio.memories.remove", { agentId, memoryId, ...STUDIO });
        },
        transition: async (agentId, memoryId, status) =>
          (await core.call("studio.memories.transition", { agentId, memoryId, status, ...STUDIO }))
            .memory,
      },
    },
    async open(url) {
      if (!PAGES.some((page) => url.startsWith(page)))
        throw new Error(`only endue.ai's and endue.live's pages open here: ${url}`);
      await core.call("shell.open", { target: url, scope: OPEN });
    },
  };
}
