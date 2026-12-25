/**
 * The message she is about to send, drawn as a small card for the chat (ADR 0960): to whom, its
 * subject, how it begins and its files, as it will go out. White, as a mail is, in the desk's own
 * type and marks. Where the page cannot draw, the same is said in words (`mailLines`).
 */
import type { Language, MessengerPicture } from "@endue-ai/bridge";
import { messengerText } from "./copy";
import type { Mail } from "./mail";

/** The card's width in points; it is drawn at twice that. */
const WIDTH = 420;
const PAD = 20;
const SCALE = 2;
/** How many lines of the body the card shows. */
export const BODY_LINES = 9;
/** People named before the rest are counted. */
const NAMED = 3;
const FAMILY =
  'system-ui, -apple-system, "Apple SD Gothic Neo", "Hiragino Sans", "PingFang SC", "Noto Sans CJK KR", sans-serif';
const INK = "#1d1b22";
const SOFT = "#77737f";
const LINE = "#e4e2e8";
const CHIP = "#f2f1f5";
/** A file's mark by its ending, as the desk's file marks are coloured. */
const MARKS: Record<string, string> = {
  pdf: "#e04436",
  doc: "#2f6fde",
  docx: "#2f6fde",
  xls: "#2c8a4b",
  xlsx: "#2c8a4b",
  csv: "#2c8a4b",
  ppt: "#d2622a",
  pptx: "#d2622a",
};

const people = (lang: Language, list: readonly string[], most: number) => {
  const named = list.slice(0, most).join(", ");
  const count = list.length - most;
  return count > 0 ? `${named} ${messengerText(lang, "card.others", { count })}` : named;
};

/** The rows above the body, with at most `most` people named: what each is, and what it says. */
function rowsOf(lang: Language, mail: Mail, most: number): [string, string][] {
  return [
    [messengerText(lang, "card.to"), people(lang, mail.to, most)],
    ...(mail.cc.length
      ? ([[messengerText(lang, "card.cc"), people(lang, mail.cc, most)]] as [string, string][])
      : []),
    ...(mail.subject
      ? ([[messengerText(lang, "card.subject"), mail.subject]] as [string, string][])
      : []),
  ];
}

/** The whole mail in words: what a card cut, and all of it for a page that cannot draw one. */
export function mailLines(lang: Language, mail: Mail): string {
  const files = mail.files.length
    ? `\n\n${messengerText(lang, "card.files")}: ${mail.files.join(", ")}`
    : "";
  const rows = rowsOf(lang, mail, mail.to.length + mail.cc.length).map(
    ([name, value]) => `${name}: **${value}**`,
  );
  return `${rows.join("\n")}\n\n${mail.body}${files}`;
}

type Pen = Pick<CanvasRenderingContext2D, "measureText">;

/** `text` in lines no wider than `width`: at a space where there is one, else between letters. */
export function wrap(pen: Pen, text: string, width: number, most: number): string[] {
  const lines: string[] = [];
  for (const row of text.split("\n")) {
    let line = "";
    for (const word of row.split(/(?<=\s)/u)) {
      if (pen.measureText((line + word).trimEnd()).width <= width) {
        line += word;
        continue;
      }
      if (line) lines.push(line.trimEnd());
      line = "";
      for (const letter of word) {
        if (line && pen.measureText(line + letter).width > width) {
          lines.push(line);
          line = "";
        }
        line += letter;
      }
    }
    lines.push(line.trimEnd());
    if (lines.length > most) break;
  }
  if (lines.length <= most) return lines;
  const kept = lines.slice(0, most);
  let end = kept[most - 1] ?? "";
  while (end && pen.measureText(`${end}…`).width > width) end = [...end].slice(0, -1).join("");
  kept[most - 1] = `${end}…`;
  return kept;
}

export interface Drawn {
  picture: MessengerPicture;
  /** Some of the body is not on it. */
  part: boolean;
}

/** The card of `mail`, or undefined where the page cannot draw. */
export function drawMail(
  lang: Language,
  mail: Mail,
  doc: Pick<Document, "createElement"> | undefined = globalThis.document,
): Drawn | undefined {
  const canvas = doc?.createElement("canvas");
  const pen = canvas?.getContext?.("2d");
  if (!canvas || !pen) return undefined;
  const width = WIDTH - PAD * 2;
  const type = (size: number, weight = 400) => `${weight} ${size}px ${FAMILY}`;

  pen.font = type(13);
  const rows = rowsOf(lang, mail, NAMED);
  const names = Math.max(...rows.map(([name]) => pen.measureText(name).width)) + 12;
  pen.font = type(14, 600);
  const values = rows.map(([, value]) => wrap(pen, value, width - names, 2));
  pen.font = type(14);
  const body = wrap(pen, mail.body, width, BODY_LINES);
  const part = mail.cut || body.join("").endsWith("…");
  pen.font = type(13, 500);
  const chips = mail.files.map((file) => {
    const tag = /\.([a-z0-9]{1,4})$/iu.exec(file)?.[1]?.toLowerCase() ?? "";
    const [name = ""] = wrap(pen, file, width - 70, 1);
    return { name, tag, width: pen.measureText(name).width + (tag ? 58 : 24) };
  });
  const head = values.reduce((sum, lines) => sum + lines.length * 20 + 4, 0);
  const text = body.length * 21;
  const files = chips.length ? 12 + chips.length * 38 : 0;
  const height = PAD + head + 8 + 13 + text + files + PAD - 4;

  canvas.width = WIDTH * SCALE;
  canvas.height = height * SCALE;
  pen.scale(SCALE, SCALE);
  pen.fillStyle = "#ffffff";
  pen.fillRect(0, 0, WIDTH, height);
  pen.textBaseline = "middle";
  let y = PAD;
  for (const [i, [name]] of rows.entries()) {
    pen.font = type(13);
    pen.fillStyle = SOFT;
    pen.fillText(name, PAD, y + 10);
    pen.font = type(14, 600);
    pen.fillStyle = INK;
    for (const line of values[i] ?? []) {
      pen.fillText(line, PAD + names, y + 10);
      y += 20;
    }
    y += 4;
  }
  y += 8;
  pen.fillStyle = LINE;
  pen.fillRect(PAD, y, width, 1);
  y += 13;
  pen.font = type(14);
  pen.fillStyle = INK;
  for (const line of body) {
    pen.fillText(line, PAD, y + 10);
    y += 21;
  }
  y += 12;
  for (const chip of chips) {
    pen.fillStyle = CHIP;
    pen.beginPath();
    pen.roundRect(PAD, y, chip.width, 30, 8);
    pen.fill();
    let x = PAD + 12;
    if (chip.tag) {
      pen.font = type(9.5, 700);
      pen.fillStyle = MARKS[chip.tag] ?? SOFT;
      pen.beginPath();
      pen.roundRect(PAD + 8, y + 7, 32, 16, 4);
      pen.fill();
      pen.fillStyle = "#ffffff";
      pen.textAlign = "center";
      pen.fillText(chip.tag.toUpperCase(), PAD + 24, y + 15.5);
      pen.textAlign = "start";
      x = PAD + 48;
    }
    pen.font = type(13, 500);
    pen.fillStyle = INK;
    pen.fillText(chip.name, x, y + 15.5);
    y += 38;
  }
  const image = canvas.toDataURL("image/png").split(",")[1];
  if (!image) return undefined;
  return { picture: { image, width: canvas.width, height: canvas.height }, part };
}
