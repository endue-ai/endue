/**
 * "할 일에도 넣어줘" (ADR 0650): a promise saved to the OS Reminders as well, through the built-in
 * connector's own save (`desk.reminders.save`, ADR 0481), in the list of the newest open reminder
 * the index holds. Reading the reminders is data:read of tasks, asked of the core once.
 */
import type { BridgeClient, Language, TaskItem } from "@endue-ai/bridge";
import type { Commands } from "../commands";
import { promiseText } from "./copy";

export const REMINDERS_SAVE = "desk.reminders.save";
const REMINDERS = "desk.reminders";

export interface TodoDeps {
  core: Pick<BridgeClient, "call">;
  commands: Pick<Commands, "has" | "run">;
  lang(): Language;
}

/** One answer per core: the person is asked once. */
const asked = new WeakMap<object, Promise<boolean>>();

function allowed(deps: TodoDeps): Promise<boolean> {
  let answer = asked.get(deps.core);
  if (!answer) {
    answer = deps.core
      .call("perm.request", {
        permission: { permission: "data:read", kinds: ["task"] },
        reason: promiseText(deps.lang(), "ask.tasks"),
      })
      .then(
        ({ granted }) => granted,
        () => false,
      );
    asked.set(deps.core, answer);
  }
  return answer;
}

/** The list the person uses: the newest open reminder's. */
async function listOf(deps: TodoDeps): Promise<string | undefined> {
  if (!(await allowed(deps))) return undefined;
  const page = await deps.core.call("data.query", {
    scope: { permission: "data:read", kinds: ["task"] },
    query: { kinds: ["task"], sort: [{ field: "updatedAt", dir: "desc" }], limit: 20 },
  });
  const tasks = page.items.filter(
    (item): item is TaskItem => item.kind === "task" && item.source.connector === REMINDERS,
  );
  const open = tasks.find((t) => t.status === "open") ?? tasks[0];
  const list = (open?.raw as { listId?: unknown } | undefined)?.listId;
  return typeof list === "string" && list ? list : undefined;
}

/** Save `title` (due at `at`, if given) to the OS Reminders; whether it was saved. */
export async function saveTodo(deps: TodoDeps, title: string, at?: number): Promise<boolean> {
  if (!deps.commands.has(REMINDERS_SAVE) || !title.trim()) return false;
  try {
    const list = await listOf(deps);
    if (!list) return false;
    const change = {
      do: "add",
      title: title.trim(),
      ...(at !== undefined ? { due: new Date(at).toISOString() } : {}),
    };
    await deps.commands.run(REMINDERS_SAVE, { list, changes: [change] });
    return true;
  } catch {
    return false;
  }
}
