// Every command the app provides, with what an agent needs to call it: a description and a JSON
// Schema for its args. The ids, titles and keywords are the manifest's (a test keeps them equal);
// registering them again with cmd.register adds the description and schema.

import { VIEWS } from "./agents.js";
import { COLUMNS } from "./board.js";
import { AGENT_IDS } from "./catalog.js";

/**
 * A command and what agents see of it (ADR 0088): `agent` offers it as a tool, `readOnly` says it
 * changes nothing the person keeps, `irreversible` (the manifest's alone) makes an agent's call
 * wait for the person's approval (ADR 0078), and `risk` says what it risks (ADR 0464).
 * @typedef {{ id: string, title: string, keywords?: string[], description: string, args?: object,
 *   agent?: boolean, readOnly?: boolean, irreversible?: boolean,
 *   risk?: "local" | "send" | "destructive" | "runs" }} CommandSpec
 */

const AGENT = { enum: [...AGENT_IDS], description: "An agent's id" };
const PROMPT = { type: "string", minLength: 1, description: "What to ask, as text" };
const MODEL = { type: "string", description: "A model name the program knows; empty: its default" };
const CARD = { type: "string", description: "A card's id; the selected card when absent" };
const FOLDER = {
  type: "string",
  maxLength: 1024,
  description:
    "A folder inside the work folder (endue.local-agents.folder, else home), relative to it, for example projects/desk; absent: the work folder",
};
const object = (
  /** @type {Record<string, object>} */ properties,
  /** @type {string[]} */ required = [],
) => ({
  type: "object",
  properties,
  ...(required.length ? { required } : {}),
  additionalProperties: false,
});

/** @type {CommandSpec[]} */
export const COMMANDS = [
  {
    id: "endue.local-agents.open",
    title: "Local agents: open",
    keywords: ["claude", "codex", "gemini", "grok", "ai"],
    description: "Show the Local agents surface, on a view when view names one.",
    args: object({ view: { enum: [...VIEWS] } }),
  },
  {
    id: "endue.local-agents.detect",
    title: "Local agents: look for agent programs",
    keywords: ["detect", "scan", "installed"],
    description:
      "Ask every known agent program (claude, codex, gemini, grok, qwen, copilot, cursor-agent, opencode) for its version, and return which are installed.",
    agent: true,
    readOnly: true,
  },
  {
    id: "endue.local-agents.list",
    title: "Local agents: list the agents",
    keywords: ["installed", "versions"],
    description:
      "Return every known agent with its state (ready, missing, broken), version and how it is kept read-only.",
    args: object({}),
    agent: true,
    readOnly: true,
  },
  {
    id: "endue.local-agents.ask",
    title: "Local agents: ask an agent",
    keywords: ["query", "question", "prompt"],
    description:
      "Ask one agent program on this computer (Claude Code, Codex, Gemini CLI and others) one question with no conversation, read-only whatever the access setting, in the work folder or a folder inside it, and return its answer. Asks for the prompt when absent; the chat's agent when agent is absent.",
    args: object({ prompt: PROMPT, agent: AGENT, model: MODEL, folder: FOLDER }),
    agent: true,
    readOnly: true,
  },
  {
    id: "endue.local-agents.work",
    title: "Local agents: hand an agent a task",
    keywords: ["delegate", "task", "edit", "run"],
    description:
      "Hand one agent program a task it may act on: it runs with its own permission settings (agent access) in the work folder or a folder inside it, may change files there and run commands, and returns its answer. Asks for the prompt when absent; the chat's agent when agent is absent.",
    args: object({ prompt: PROMPT, agent: AGENT, model: MODEL, folder: FOLDER }),
    agent: true,
    irreversible: true,
    risk: "runs",
  },
  {
    id: "endue.local-agents.chat",
    title: "Local agents: chat",
    keywords: ["conversation", "talk", "message"],
    description:
      "Show the chat with an agent; with prompt, send it in the conversation and return the answer.",
    args: object({ agent: AGENT, prompt: PROMPT }),
  },
  {
    id: "endue.local-agents.new-chat",
    title: "Local agents: new conversation",
    keywords: ["clear", "reset", "start over"],
    description: "Start the agent's conversation over: no messages, no session.",
    args: object({ agent: AGENT }),
  },
  {
    id: "endue.local-agents.use",
    title: "Local agents: talk to another agent",
    keywords: ["switch", "pick", "agent"],
    description: "Make agent the chat's agent. Asks which when absent.",
    args: object({ agent: AGENT }),
  },
  {
    id: "endue.local-agents.model",
    title: "Local agents: set the conversation's model",
    keywords: ["model", "opus", "gpt", "flash"],
    description: "The model the agent's conversation asks for. Asks when model is absent.",
    args: object({ model: MODEL, agent: AGENT }),
  },
  {
    id: "endue.local-agents.compare",
    title: "Local agents: compare answers",
    keywords: ["side by side", "all", "fan out"],
    description:
      "Ask several agents the same question at once, show the answers side by side and return them. Asks for the prompt when absent; the last agents compared when agents is absent.",
    args: object({ prompt: PROMPT, agents: { type: "array", items: AGENT, minItems: 1 } }),
  },
  {
    id: "endue.local-agents.board",
    title: "Local agents: board",
    keywords: ["kanban", "tasks", "cards"],
    description: "Read the board's cards and their columns.",
    agent: true,
    readOnly: true,
  },
  {
    id: "endue.local-agents.add-card",
    title: "Local agents: add a card",
    keywords: ["task", "new", "kanban"],
    description:
      "Add a card to the board's To do and return it: a prompt for one agent, which runs when the person moves it to Running. Asks for the prompt when absent.",
    args: object({ prompt: PROMPT, title: { type: "string" }, agent: AGENT }),
    agent: true,
  },
  {
    id: "endue.local-agents.run-card",
    title: "Local agents: run the card",
    keywords: ["start", "task"],
    description:
      "Put a card in Running: its agent answers it when there is room, and the card moves to Done or Failed.",
    args: object({ card: CARD }),
  },
  {
    id: "endue.local-agents.move-card",
    title: "Local agents: move the card",
    keywords: ["column", "kanban"],
    description: "Put a card in a column. Into running runs it; out of running stops it.",
    args: object({ card: CARD, column: { enum: [...COLUMNS] } }, ["column"]),
  },
  {
    id: "endue.local-agents.remove-card",
    title: "Local agents: remove the card",
    keywords: ["delete", "task"],
    description: "Remove a card, stopping it when it runs.",
    args: object({ card: CARD }),
  },
  {
    id: "endue.local-agents.clear-done",
    title: "Local agents: clear Done",
    keywords: ["archive", "clean"],
    description: "Remove every card in Done and return how many went.",
  },
  {
    id: "endue.local-agents.activity",
    title: "Local agents: activity",
    keywords: ["runs", "history", "log"],
    description: "Read this session's runs, newest first: agent, prompt, state, answer.",
    agent: true,
    readOnly: true,
  },
  {
    id: "endue.local-agents.stop",
    title: "Local agents: stop",
    keywords: ["cancel", "abort", "kill"],
    description:
      "Stop a run you started, named by its run id or by the invocation id of the ask or work call that started it. Without either, only the desk can stop all runs.",
    args: object({
      run: { type: "string" },
      invocation: {
        type: "string",
        description: "The invocation id of the ask or work call that started the run",
      },
    }),
    agent: true,
  },
  {
    id: "endue.local-agents.transcript",
    title: "Local agents: read a transcript",
    keywords: ["history", "chat", "conversation"],
    description: "Read the latest text messages in the named agent's saved conversation.",
    args: object({ agent: AGENT }, ["agent"]),
    agent: true,
    readOnly: true,
  },
];

/**
 * Register every command again with its description and schema. The manifest already declares
 * them, so this updates the app's own entries; a desk that refuses keeps the manifest's.
 * @param {Pick<import("@endue-ai/app-sdk").AppBridge, "call">} bridge
 */
export function registerSchemas(bridge) {
  for (const { id, title, keywords, description, args, agent, readOnly } of COMMANDS) {
    void bridge
      .call("cmd.register", {
        id,
        title,
        description,
        ...(keywords ? { keywords } : {}),
        argsSchema: args ?? object({}),
        ...(agent ? { agent } : {}),
        ...(readOnly ? { readOnly } : {}),
      })
      .catch(() => {});
  }
}
