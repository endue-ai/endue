/**
 * The draft of what the person promised in a call (ADR 0951): one ask of the desk's brain, with
 * what the call said and what the person's own earlier files say (`related.ts`), answers a title,
 * the rows of a sheet or the text of a document, what goes in the mail, and the one line and value
 * the question at the end shows. Prices, amounts and dates come from the call or from those files:
 * what neither says is left blank and named, never made up.
 */
import type { AskTool } from "../propose/asker";
import type { CallPromise } from "../subtitles/promises";

export const MAX_ROWS = 30;
export const MAX_COLS = 8;
const MAX_CELL = 200;
const MAX_TITLE = 80;
const MAX_TEXT = 12_000;
const MAX_MISSING = 5;
/** The most of the call the prompt holds: its newest lines. */
const MAX_LINES = 40;

export interface Draft {
  title: string;
  /** A sheet: its heading and its rows, each as long as the heading. */
  columns: string[];
  rows: string[][];
  /** A document's or a message's own text (Markdown). */
  text: string;
  /** What is left blank because nobody said it, in a few words each. */
  missing: string[];
  /** What it is in a few words, and its one number: "견적서 40석 · 12개월", "15,120,000원". */
  label: string;
  value: string;
  /** What it is as a sentence names it: "견적서", "the quote". */
  noun: string;
  subject: string;
  body: string;
}

const words = (max: number) => ({ type: "string", maxLength: max }) as const;

export const DRAFT_TOOL: AskTool = {
  name: "promise_draft",
  description: "The draft of what the person promised, ready for them to look at and send.",
  schema: {
    type: "object",
    properties: {
      title: words(200),
      columns: { type: "array", maxItems: MAX_COLS, items: words(100) },
      rows: {
        type: "array",
        maxItems: MAX_ROWS,
        items: { type: "array", maxItems: MAX_COLS, items: words(400) },
      },
      text: words(MAX_TEXT),
      missing: { type: "array", maxItems: 10, items: words(100) },
      label: words(100),
      noun: words(60),
      value: words(60),
      subject: words(200),
      body: words(4000),
    },
    required: ["title", "label", "noun", "subject", "body"],
    additionalProperties: false,
  },
};

export interface DraftContext {
  /** The person's own name, for the mail's end. */
  from?: string;
  /** Whom it goes to, by name. */
  to: readonly string[];
  meeting?: string;
  /** The call's lines so far, the person's own marked `(me)`. */
  lines: readonly string[];
  /** What the person's earlier files say about it. */
  related: readonly { name: string; text: string }[];
  /** The language of the draft, and of the mail around it: the one the others speak. */
  lang: string;
  theirs: string;
  /** The heading a new sheet begins with. */
  columns: readonly string[];
  today: string;
}

/** The prompt that asks for the draft of `promise`, in at most `budget` characters. */
export function draftPrompt(promise: CallPromise, c: DraftContext, budget: number): string {
  const { kind } = promise;
  const head = [
    `In a call that is still going, the person promised: ${promise.what}${promise.by ? ` (${promise.by})` : ""}. Draft it now, so that it is ready to look at and send when the call ends.`,
    `It is ${c.today}.${c.meeting ? ` The call: ${c.meeting}.` : ""}${c.to.length ? ` It goes to ${c.to.join(", ")}.` : ""}${c.from ? ` The person's name: ${c.from}.` : ""}`,
    kind === "sheet"
      ? `Give columns and rows, each row one text per column: the lines of the sheet with their quantity, unit price and amount, then discounts, then the total last. Use the columns ${c.columns.join(", ")} unless an earlier file has its own. Write numbers with separators and no currency sign, and check every product and sum.`
      : kind === "message"
        ? "The mail is all there is to send: write it whole in body, and leave text out."
        : "Give text: the whole draft in Markdown, short and ready to send.",
    `Prices, amounts, quantities, dates and terms come only from the call and the earlier files below. Leave a cell or a place blank when neither says it, and name it in missing, in ${c.lang}. Never make one up, and never take a price from a file about something else.`,
    `Write the ${kind === "sheet" ? "sheet" : "draft"} in the language of the earlier file it follows, else in ${c.lang}. Write subject and body, a mail of two to four sentences with a greeting and the person's name, in ${c.theirs}${kind === "message" ? "" : "; it says what is attached and leaves out anything missing"}.`,
    `title: its heading. label: what it is with its main terms, in ${c.lang}, at most 30 characters. noun: what it is as a sentence names it, in ${c.lang} ("the quote", "견적서"). value: its total with the currency, or empty.`,
  ].join("\n");
  const said = `\n\nThe call so far:\n${c.lines.slice(-MAX_LINES).join("\n")}`;
  let rest = budget - head.length - said.length;
  const files = c.related.flatMap(({ name, text }) => {
    const file = `\n\nEarlier file "${name}":\n${text}`;
    if (rest < 500) return [];
    const kept = file.slice(0, rest);
    rest -= kept.length;
    return [kept];
  });
  return `${head}${said}${files.length ? files.join("") : "\n\nNo earlier file was found."}`;
}

const one = (value: unknown, max: number): string => {
  if (typeof value !== "string") return "";
  const line = value.replace(/\s+/gu, " ").trim();
  return [...line].length > max ? `${[...line].slice(0, max - 1).join("")}…` : line;
};
const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);

/** The draft `value` gives, or undefined when it holds none of the kind that was promised. */
export function draftOf(value: unknown, kind: CallPromise["kind"]): Draft | undefined {
  if (typeof value !== "object" || value === null) return undefined;
  const given = value as Record<string, unknown>;
  const columns = list(given.columns)
    .map((c) => one(c, MAX_CELL))
    .slice(0, MAX_COLS);
  const rows = list(given.rows)
    .slice(0, MAX_ROWS)
    .map((row) => columns.map((_, i) => one(list(row)[i], MAX_CELL)))
    .filter((row) => row.some(Boolean));
  const text = typeof given.text === "string" ? given.text.trim().slice(0, MAX_TEXT) : "";
  const body = typeof given.body === "string" ? given.body.trim() : "";
  const holds = { sheet: rows.length > 0, message: body !== "" } as Partial<
    Record<string, boolean>
  >;
  if (!(holds[kind] ?? text !== "")) return undefined;
  const missing = list(given.missing)
    .map((m) => one(m, 40))
    .filter(Boolean);
  return {
    title: one(given.title, MAX_TITLE),
    columns,
    rows,
    text,
    missing: missing.slice(0, MAX_MISSING),
    label: one(given.label, 40),
    value: one(given.value, 24),
    noun: one(given.noun, 40),
    subject: one(given.subject, 200),
    body,
  };
}
