/**
 * Part of an app Eris made, changed (#1935): exact replacements in its files, each text found
 * exactly once in what the edits before it left, applied in order, all or nothing. The text put in
 * goes in as it is. Pure.
 */
import type { AppSaveFile } from "@endue-ai/bridge";

/** The most edits one change takes. */
export const EDITS_MOST = 50;
/** The file an edit changes when it names none: the page every app she makes has. */
const PAGE = "index.html";

/** One replacement: `find`, copied exactly from the file, becomes `replace`. */
export interface Edit {
  find: string;
  replace: string;
  path?: string;
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** The edits `value` gives, or an Error that says what to give. */
export function readEdits(value: unknown): Edit[] {
  if (!Array.isArray(value))
    throw new Error(
      "Give edits: a list of { find, replace }, each find copied exactly from the app.",
    );
  if (value.length === 0) throw new Error("Give at least one edit.");
  if (value.length > EDITS_MOST) throw new Error(`Give at most ${EDITS_MOST} edits at once.`);
  return value.map((item, n) => {
    const at = `Edit ${n + 1}`;
    if (!isObject(item)) throw new Error(`${at}: give { find, replace }.`);
    const { find, replace, path } = item;
    if (typeof find !== "string") throw new Error(`${at}: find is the exact text to change.`);
    if (!find) throw new Error(`${at}: find is empty; copy the text to change from the app.`);
    if (typeof replace !== "string")
      throw new Error(`${at}: replace is the text to put there, empty to take it out.`);
    if (path !== undefined && typeof path !== "string")
      throw new Error(`${at}: path names one of the app's files.`);
    return { find, replace, ...(path === undefined ? {} : { path }) };
  });
}

/** How many times `find` is in `text`, overlapping ones too. */
function count(text: string, find: string): number {
  let found = 0;
  for (let at = text.indexOf(find); at !== -1; at = text.indexOf(find, at + 1)) found += 1;
  return found;
}

/** `files` with `edits` made, in order; an Error naming the first edit that cannot be made. */
export function applyEdits(files: readonly AppSaveFile[], edits: readonly Edit[]): AppSaveFile[] {
  const texts = new Map(files.map((file) => [file.path, file.text]));
  edits.forEach((edit, n) => {
    const at = `Edit ${n + 1}`;
    const path = edit.path ?? PAGE;
    const text = texts.get(path);
    if (text === undefined)
      throw new Error(
        `${at}: the app has no file ${path}; its files are ${[...texts.keys()].join(", ")}.`,
      );
    const found = count(text, edit.find);
    if (found === 0)
      throw new Error(
        `${at}: its find text is not in ${path}. Read the app again and copy the text exactly, spaces and line breaks too.`,
      );
    if (found > 1)
      throw new Error(
        `${at}: its find text is in ${path} ${found} times. Give more of the text around it, so it is found once.`,
      );
    const start = text.indexOf(edit.find);
    texts.set(path, text.slice(0, start) + edit.replace + text.slice(start + edit.find.length));
  });
  return files.map((file) => ({ path: file.path, text: texts.get(file.path) ?? file.text }));
}
