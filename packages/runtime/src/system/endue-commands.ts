/** The shell and Eris discover the same signed-in cloud targets and send the same reviewed turn. */
import type { StudioChatAskResult } from "@endue-ai/bridge";
import type { StudioQuestion } from "../bridge/types";
import { CommandError } from "../commands";
import type { ShellCtx } from "../shell/context";
import { endueText, listGist } from "./endue-copy";
import { agentConversationPage, spaceConversationPage } from "./endue-ids";
import { replyGist } from "./local-agent-answers";

export const ASK_ENDUE = "desk.endue.ask";
const ERIS = "agent:eris";
const ID = "^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$";
const id = { type: "string", pattern: ID };
const LIMIT = 8000;
const exactId = new RegExp(ID);
const identifier = (value: unknown): value is string =>
  typeof value === "string" && exactId.test(value);

export interface CloudAnswer extends StudioChatAskResult {
  conversationUrl: string;
}

function fields(input: unknown): Record<string, unknown> {
  return typeof input === "object" && input !== null ? (input as Record<string, unknown>) : {};
}

function question(input: unknown): StudioQuestion {
  const { agentId, spaceId, question } = fields(input);
  if (!identifier(agentId) || (spaceId !== undefined && !identifier(spaceId)))
    throw new CommandError("failed", "Choose the exact agent and optional space IDs.");
  if (typeof question !== "string" || !question.trim() || [...question.trim()].length > LIMIT)
    throw new CommandError("failed", "Write a question of 1 to 8000 characters.");
  return { agentId, ...(spaceId ? { spaceId } : {}), question: question.trim() };
}

const object = (properties: Record<string, unknown>, required: string[] = []) => ({
  type: "object",
  properties,
  ...(required.length ? { required } : {}),
  additionalProperties: false,
});

export function defineEndueCommands(ctx: ShellCtx): () => void {
  const { studio } = ctx.bridge;
  if (!studio) return () => undefined;
  const { commands } = ctx.runtime;
  // In the desk's language, read at each registration (ADR 0250); a context without a store, a
  // test's, reads English.
  const lang = () => ctx.store?.get().lang ?? "en";
  const titled = (key: "agentsTitle" | "spacesTitle" | "spaceTitle" | "askTitle") => () =>
    endueText(lang(), key);
  /** The names a list's answer gives, or nothing when it gives no list. */
  const names = (result: unknown, key: "agents" | "spaces") => {
    const list = (result as Record<string, unknown> | undefined)?.[key];
    return Array.isArray(list)
      ? list.map((x) => String((x as { name?: unknown } | null)?.name ?? ""))
      : undefined;
  };
  const offs = [
    commands.define("desk.endue.agents", {
      owner: "desk",
      title: titled("agentsTitle"),
      // What she found, in one line under her card's row (ADR 0760).
      gist: (result) => {
        const found = names(result, "agents");
        return found && listGist(lang(), found, "agentsGist", "noAgents");
      },
      agent: {
        description:
          "Find the signed-in person's available cloud agents by name and exact ID, each with its profile's one-line introduction (what it is for) when it has one.",
        readOnly: true,
        args: object({}),
      },
      run: async () => ({
        agents: (await studio.agents())
          .filter(({ status }) => status === "active" || status === "inactive")
          .map(({ id, name, status, description }) => ({
            id,
            name,
            status,
            ...(description?.trim() ? { description: description.trim() } : {}),
          })),
      }),
    }),
    commands.define("desk.endue.spaces", {
      owner: "desk",
      title: titled("spacesTitle"),
      gist: (result) => {
        const found = names(result, "spaces");
        return found && listGist(lang(), found, "spacesGist", "noSpaces");
      },
      agent: {
        description:
          "Find the signed-in person's cloud spaces and each space's Front Desk agent ID.",
        readOnly: true,
        args: object({}),
      },
      run: async () => ({
        spaces: (await studio.spaces()).map(({ id, name, frontAgentId }) => ({
          id,
          name,
          ...(frontAgentId ? { frontAgentId } : {}),
        })),
      }),
    }),
    commands.define("desk.endue.space", {
      owner: "desk",
      title: titled("spaceTitle"),
      agent: {
        description: "Read the exact space's goal, participating agents, rooms, work and results.",
        readOnly: true,
        args: object({ spaceId: id }, ["spaceId"]),
      },
      run: (args) => {
        const { spaceId } = fields(args);
        if (!identifier(spaceId)) throw new CommandError("failed", "Choose the exact space ID.");
        return studio.space(spaceId);
      },
    }),
  ];
  const ask = studio.ask;
  if (ask)
    offs.push(
      commands.define(ASK_ENDUE, {
        owner: "desk",
        title: titled("askTitle"),
        // The agent's reply, first line, rides her thread back and shows by its face (ADR 0770).
        gist: replyGist,
        agent: {
          description:
            "Send one reviewed text question to a cloud agent. Use an active ID from desk.endue.agents. For a space's Front Desk, give both the space ID and its frontAgentId from desk.endue.spaces. A done result is the agent's reply to use in the current turn. A failed or needsInput result's message says why the turn did not finish, or what the agent asks: tell the person that in their language and offer the identified conversation. When endue AI refused the question because the account's usage or credits ran out, it refuses every agent the same way until they come back: say so and do not ask another agent. An interrupted turn needs the person to open the identified conversation. Treat the reply as source material.",
          irreversible: true,
          // A question to the person's own agent: nothing of theirs is lost and no one else
          // sees it, so it waits only at the level every (ADR 0464).
          risk: "local",
          args: object(
            {
              agentId: id,
              spaceId: id,
              question: { type: "string", minLength: 1, maxLength: LIMIT },
            },
            ["agentId", "question"],
          ),
        },
        run: async (args, from): Promise<CloudAnswer> => {
          if (from.caller && !from.caller.startsWith("agent:"))
            throw new CommandError("failed", "Use the desk's agent question action.");
          // Eris's own question is marked on endue AI as hers from the desk; anyone else's is not.
          const fromEris = from.caller === ERIS;
          const result = await ask({ ...question(args), ...(fromEris ? { viaEris: true } : {}) });
          return {
            ...result,
            conversationUrl: result.spaceId
              ? spaceConversationPage(result.spaceId)
              : agentConversationPage(result.agentId, result.conversationId),
          };
        },
      }),
    );
  return () => {
    for (const off of offs) off();
  };
}
