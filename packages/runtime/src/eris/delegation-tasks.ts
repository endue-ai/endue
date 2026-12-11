/** What Eris delegates (ADR 0445): a task's shape and its checks as desk.eris.delegate takes it, the
 * schema her tool offers, and how a worker's answer reads as the task's end. */
import { CommandError } from "../commands";

export const MAX_BATCH = 16;
const ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/;

export type HelperState =
  | "queued"
  | "running"
  | "done"
  | "failed"
  | "stopped"
  | "needs_input"
  | "interrupted";

export interface Assignment {
  source: "local" | "endue";
  agent: string;
  task: string;
  changeFiles?: boolean;
  folder?: string;
  after?: number[];
}

export interface Helper extends Assignment {
  id: string;
  batch: string;
  name: string;
  state: HelperState;
  text: string;
  conversationUrl?: string;
}

/** How a task ended. */
export type End = Pick<Helper, "state" | "text" | "conversationUrl">;

export const fields = (arg: unknown) => (arg ?? {}) as Record<string, unknown>;
export const bad = (text: string) => new CommandError("failed", text);

export function assignments(input: unknown): Assignment[] {
  const tasks = fields(input).tasks;
  if (!Array.isArray(tasks) || !tasks.length || tasks.length > MAX_BATCH)
    throw bad("Give one to sixteen tasks.");
  return tasks.map((raw, index) => {
    const { source, agent, task, changeFiles, folder, after } = fields(raw);
    if (source !== "endue" && source !== "local") throw bad("Choose local or endue.");
    if (typeof agent !== "string" || !ID.test(agent))
      throw bad("Choose an exact agent ID from the corresponding directory.");
    if (typeof task !== "string" || !task.trim() || [...task].length > 8000)
      throw bad("Give each agent a task of 1 to 8000 characters.");
    if (
      (changeFiles !== undefined && (source !== "local" || typeof changeFiles !== "boolean")) ||
      (folder !== undefined &&
        (source !== "local" ||
          typeof folder !== "string" ||
          !folder.trim() ||
          folder.length > 1024))
    )
      throw bad("Only local tasks take a work folder and changeFiles.");
    if (
      after !== undefined &&
      (!Array.isArray(after) ||
        after.length > index ||
        !after.every((n) => Number.isInteger(n) && n >= 1 && n <= index) ||
        new Set(after).size !== after.length)
    )
      throw bad("Dependencies must name distinct earlier task numbers, starting at one.");
    return {
      ...(Array.isArray(after) ? { after: after as number[] } : {}),
      source,
      agent,
      task: task.trim(),
      ...(changeFiles === true ? { changeFiles } : {}),
      ...(typeof folder === "string" ? { folder } : {}),
    };
  });
}

export const taskSpec = {
  type: "object",
  properties: {
    source: { type: "string", enum: ["local", "endue"] },
    agent: {
      type: "string",
      description:
        "An installed local agent ID from endue.local-agents.list or an active registered cloud ID from desk.endue.agents.",
    },
    task: { type: "string", minLength: 1, maxLength: 8000 },
    after: {
      type: "array",
      items: { type: "integer", minimum: 1 },
      maxItems: MAX_BATCH - 1,
      description:
        "Earlier task numbers (starting at 1) whose successful answers this worker needs. Their replies accompany the task and its review.",
    },
    changeFiles: {
      type: "boolean",
      description: "Local only. Request reviewed agent access for work that changes files.",
    },
    folder: {
      type: "string",
      maxLength: 1024,
      description: "Local only. A folder inside the configured work folder.",
    },
  },
  required: ["source", "agent", "task"],
  additionalProperties: false,
};

const ENDED = new Set<unknown>(["done", "needs_input", "interrupted", "stopped"]);

/** A worker command's answer as the task's end. */
export function outcome(source: Assignment["source"], raw: unknown): End {
  const value = fields(raw);
  const said = source === "local" ? value.ending : value.state;
  const state = said === "needsInput" ? "needs_input" : said; // as studio.chat.ask spells it
  const answer = source === "local" ? value.error || value.answer : value.text || value.message;
  return {
    state: ENDED.has(state) ? (state as HelperState) : "failed",
    text: typeof answer === "string" ? answer.slice(0, 8000) : "",
    ...(source === "endue" && typeof value.conversationUrl === "string"
      ? { conversationUrl: value.conversationUrl }
      : {}),
  };
}
