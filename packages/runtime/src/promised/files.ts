/**
 * The files a call's drafts are kept in (ADR 0951): one folder per call in the desk's own
 * `~/.desk/drafts/`, which the runtime may write and nothing else of the person's. A sheet is a CSV
 * that every spreadsheet reads, a document is Markdown. The names are what goes with the mail, so
 * they say what the file is.
 */
import type { BridgeClient } from "@endue-ai/bridge";

export const DRAFTS = "~/.desk/drafts";
const MAX_NAME = 60;
/** Tells every spreadsheet that the text is UTF-8. */
const BOM = "\uFEFF";

/** `text` as a file's name, without its ending. */
export function fileName(text: string): string {
  const plain = text
    .normalize("NFC")
    .replace(/[\p{Cc}/\\:*?"<>|]+/gu, " ")
    .replace(/\s+/gu, " ")
    .trim()
    .replace(/^[.\s]+/u, "");
  return [...plain].slice(0, MAX_NAME).join("").trim() || "draft";
}

const cell = (text: string) => (/[",\r\n]/u.test(text) ? `"${text.replace(/"/gu, '""')}"` : text);

/** Rows as a CSV file; a cell that a spreadsheet would run as a formula stays the text it is. */
export const csvOf = (rows: readonly (readonly string[])[]): string =>
  `${BOM}${rows.map((row) => row.map((c) => cell(plainCell(c))).join(",")).join("\r\n")}\r\n`;

/** What the call or a file said is never a formula: "=…" would run where the mail is opened. */
const plainCell = (text: string) =>
  /^[=@\t\r]/u.test(text) || /^[+-](?![\d.,])/u.test(text) ? `'${text}` : text;

export interface DraftFiles {
  /** Where a file named `name` is kept; the second of a name gets a number. */
  pathOf(name: string, ending: "csv" | "md" | "ics"): string;
  write(path: string, text: string): Promise<void>;
}

/** The files of the call that began at `at` (the person's clock). */
export function draftFiles(core: Pick<BridgeClient, "call">, at: Date): DraftFiles {
  const two = (n: number) => String(n).padStart(2, "0");
  const day = `${at.getFullYear()}-${two(at.getMonth() + 1)}-${two(at.getDate())}`;
  const dir = `${DRAFTS}/${day}-${two(at.getHours())}${two(at.getMinutes())}${two(at.getSeconds())}`;
  const taken = new Set<string>();
  return {
    pathOf: (name, ending) => {
      const base = fileName(name);
      let path = `${dir}/${base}.${ending}`;
      for (let n = 2; taken.has(path.toLowerCase()); n++) path = `${dir}/${base} ${n}.${ending}`;
      taken.add(path.toLowerCase());
      return path;
    },
    write: async (path, content) => {
      await core.call("fs.write", {
        path,
        content,
        encoding: "utf8",
        createDirs: true,
        scope: { permission: "fs:write", paths: [path, dir, DRAFTS] },
      });
    },
  };
}
