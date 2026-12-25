/** What `desk.eris.helpers` answers: a listing that fits in what her brain reads of one result.
 * A brain keeps the first 16,000 bytes of a tool's answer, and a night of tasks with full
 * answers ran to 46,000 characters, so she read a list cut in the middle. The plain listing
 * now shows previews, newest first, until a byte budget, and counts what it left out; a batch
 * reads its answers longer, and an id reads one task whole. */
import type { Helper } from "./delegation-tasks";

/** What the plain listing may take, in UTF-8 bytes: well inside the 16,000 a brain reads. */
export const LIST_BYTES = 9_000;
const TASK_CHARS = 100;
const PREVIEW_CHARS = 160;
const BATCH_TASK_CHARS = 400;
const BATCH_TEXT_CHARS = 1_500;

export interface HelperListing {
  tasks: Partial<Helper>[];
  /** How many tasks there are in all, and how many in each state. */
  total?: number;
  states?: Record<string, number>;
  /** Tasks past the budget, older than the ones listed, counted by batch. */
  older?: number;
  olderBatches?: { batch: string; tasks: number; states: Record<string, number> }[];
  /** How to read more: present when the listing shortened or left out anything. */
  note?: string;
}

/** Cuts text to `max` characters, by code point so Korean and emoji stay whole. */
export function clip(text: string, max: number): string {
  const points = Array.from(text.trim());
  return points.length <= max ? points.join("") : `${points.slice(0, max).join("").trimEnd()}…`;
}

const bytes = (value: unknown) => new TextEncoder().encode(JSON.stringify(value)).length;

function preview(row: Helper): Partial<Helper> {
  return {
    id: row.id,
    ...(row.batch ? { batch: row.batch } : {}),
    name: row.name,
    source: row.source,
    state: row.state,
    task: clip(row.task, TASK_CHARS),
    ...(row.text.trim() ? { text: clip(row.text, PREVIEW_CHARS) } : {}),
  };
}

function counts(rows: Helper[]): Record<string, number> {
  const states: Record<string, number> = {};
  for (const row of rows) states[row.state] = (states[row.state] ?? 0) + 1;
  return states;
}

export function listHelpers(rows: Helper[], ask: { batch?: string; id?: string }): HelperListing {
  if (ask.id) return { tasks: rows.filter((row) => row.id === ask.id) };
  if (ask.batch) {
    let cut = false;
    const tasks = rows
      .filter((row) => row.batch === ask.batch)
      .map((row) => {
        const text = clip(row.text, BATCH_TEXT_CHARS);
        cut ||= text.endsWith("…") && text !== row.text.trim();
        return { ...row, task: clip(row.task, BATCH_TASK_CHARS), text };
      });
    return cut ? { tasks, note: "Long answers are cut; read one whole with id." } : { tasks };
  }
  const tasks: Partial<Helper>[] = [];
  let used = 0;
  for (const row of rows) {
    const item = preview(row);
    const size = bytes(item) + 1;
    if (tasks.length > 0 && used + size > LIST_BYTES) break;
    tasks.push(item);
    used += size;
  }
  const left = rows.slice(tasks.length);
  return {
    total: rows.length,
    states: counts(rows),
    tasks,
    ...(left.length > 0
      ? { older: left.length, olderBatches: batches(left.filter((row) => row.batch)) }
      : {}),
    note: "Newest first, with previews. Read a batch for its answers, an id for one whole, or more:true for tasks older than these.",
  };
}

/** The tasks past the budget, as one line per batch, so a batch can still be asked for. */
function batches(
  rows: Helper[],
): { batch: string; tasks: number; states: Record<string, number> }[] {
  const seen = new Map<string, Helper[]>();
  for (const row of rows) seen.set(row.batch, [...(seen.get(row.batch) ?? []), row]);
  return [...seen].map(([batch, group]) => ({ batch, tasks: group.length, states: counts(group) }));
}
