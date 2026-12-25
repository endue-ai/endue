/**
 * A promised sheet on the desk (ADR 0951): it opens at once with its heading and blank rows, so the
 * person sees that it began, and its cells fill in one after another once the draft is there. The
 * cells are set through Sheets' own command, so what shows is what Sheets holds. Then the whole of
 * it is written to its file and read again, with whatever the person typed in the meantime. If they
 * turned to another file, the filling stops and the file is written all the same.
 */
import type { Commands } from "../commands";
import type { Draft } from "./draft";
import { csvOf, type DraftFiles } from "./files";

export const SHEETS = "endue.sheets";
const EDIT = "endue.sheets.edit";
const READ = "endue.sheets.read";
const REVERT = "desk.files.revert";
/** Rows a new sheet begins with, under its heading. */
const BLANK_ROWS = 5;
/** The pace of the cells, and the most the whole sheet takes. */
const CELL_MS = 225;
const FILL_MS = 3600;

export interface SheetDeps {
  commands: Pick<Commands, "run">;
  files: Pick<DraftFiles, "write">;
  /** Resolves after `ms` on the desk's clock. */
  wait(ms: number): Promise<void>;
  /** Nothing moves: the sheet shows whole at once. */
  still?(): boolean;
}

const blank = (columns: readonly string[], rows: number) => [
  [...columns],
  ...Array.from({ length: rows }, () => columns.map(() => "")),
];

export const blankSheet = (columns: readonly string[]) => csvOf(blank(columns, BLANK_ROWS));

const columnAt = (c: number) => String.fromCharCode(65 + c);

/** Fill the open sheet at `path`, begun with `columns`, with `draft`, and write it to its file. */
export async function fillSheet(
  deps: SheetDeps,
  path: string,
  columns: readonly string[],
  draft: Pick<Draft, "columns" | "rows">,
): Promise<void> {
  const { commands, files } = deps;
  const again = () => Promise.resolve(commands.run(REVERT, { buffer: `file:${path}` }));
  const whole = [draft.columns, ...draft.rows];
  const same =
    draft.columns.length === columns.length && draft.columns.every((c, i) => c === columns[i]);
  let shown = !deps.still?.();
  if (shown && (!same || draft.rows.length > BLANK_ROWS)) {
    // Another shape than it began with: its own heading, and room for each of its rows.
    await files.write(path, csvOf(blank(draft.columns, draft.rows.length)));
    shown = await again().then(
      () => true,
      () => false,
    );
  }
  const cells = draft.rows.flatMap((row, r) =>
    row.flatMap((text, c) => (text ? [{ at: `${columnAt(c)}${r + 2}`, text }] : [])),
  );
  const pace = Math.min(CELL_MS, FILL_MS / Math.max(1, cells.length));
  if (shown)
    for (const { at, text } of cells) {
      await deps.wait(pace);
      const set = await Promise.resolve(
        commands.run(EDIT, { path, range: at, values: [[text]] }),
      ).then(
        () => true,
        () => false,
      );
      // The person turned to another file, or closed it: the file still gets the whole draft.
      if (!set) {
        shown = false;
        break;
      }
    }
  await files.write(path, csvOf(shown ? await onScreen(commands, path, whole) : whole));
  await again().catch(() => {});
}

/** The sheet as it stands in Sheets, the person's own edits in it; `draft` where it cannot be read. */
async function onScreen(
  commands: Pick<Commands, "run">,
  path: string,
  draft: readonly (readonly string[])[],
): Promise<readonly (readonly string[])[]> {
  const values = await valuesOf(commands, path);
  if (!values) return draft;
  const rows = [...values.values];
  // The blank rows a short draft left at the end are no part of it.
  while (rows.length > draft.length && rows.at(-1)?.every((cell) => cell === "")) rows.pop();
  return rows;
}

async function valuesOf(commands: Pick<Commands, "run">, path: string) {
  const read = (await Promise.resolve(commands.run(READ, { path })).catch(() => undefined)) as
    | { values?: unknown; unsaved?: unknown; more?: unknown }
    | undefined;
  const { values, unsaved, more } = read ?? {};
  // A sheet read only in part would be cut by writing it back.
  if (!Array.isArray(values) || values.length === 0 || more === true) return undefined;
  return { values: values as string[][], unsaved: unsaved === true };
}

/** Write what the person changed since and did not save, so the file that goes is the one they see. */
export async function keepEdits(deps: SheetDeps, path: string): Promise<void> {
  const now = await valuesOf(deps.commands, path);
  if (!now?.unsaved) return;
  await deps.files.write(path, csvOf(now.values));
  await Promise.resolve(deps.commands.run(REVERT, { buffer: `file:${path}` })).catch(() => {});
}
