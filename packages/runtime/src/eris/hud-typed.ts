/**
 * Lines the person typed on her island over other apps, and her answer to them. A line goes to her
 * as one typed on the desk does, without the desk coming forward. While it waits, the island at
 * rest says what she is at: that line, until a task of hers says it better. The next thing she
 * says is its answer: it shows with Listening off too, whole, for as long as it takes to read.
 */
import type { Language } from "@endue-ai/bridge";
import { erisText } from "./copy";
import type { HudView } from "./hud-view";
import { firstLine } from "./island-work";

/** The most of an answer the island shows. */
export const ANSWER_MAX = 600;
/** The longest an answer stays by itself. */
export const ANSWER_MS = 30_000;

const MAX_LINE = 140;

/** One line of at most `MAX_LINE` characters. */
export const oneLine = (text: string): string => {
  const line =
    text
      .split("\n")
      .find((l) => l.trim())
      ?.trim() ?? "";
  return line.length > MAX_LINE ? `${line.slice(0, MAX_LINE - 1)}…` : line;
};

/** An answer as the island shows it: its lines that say something, held to `ANSWER_MAX`. */
export const whole = (text: string): string => {
  const said = text
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean)
    .join("\n");
  const letters = [...said];
  return letters.length > ANSWER_MAX ? `${letters.slice(0, ANSWER_MAX - 1).join("")}…` : said;
};

export class TypedLines {
  #waiting: string[] = [];
  #answer = "";

  /** Send `text` with `run`; `ended` once its turn ended, answered or not. */
  ask(text: string, run: (text: string) => Promise<unknown>, ended: () => void): void {
    this.#answer = "";
    this.#waiting.push(text);
    const over = () => {
      const at = this.#waiting.indexOf(text);
      if (at >= 0) this.#waiting.splice(at, 1);
      ended();
    };
    run(text).then(over, over);
  }

  /** She said `text`: the answer to a line typed here while one waits, and no one else's. */
  said(text: string): boolean {
    this.#answer = this.#waiting.length > 0 ? whole(text) : "";
    return this.#answer !== "";
  }

  /** Her answer to a line typed here, while it is the last thing she said. */
  get answer(): string {
    return this.#answer;
  }

  forget(): void {
    this.#answer = "";
  }

  /** The island at rest while a line typed here waits and nothing else says what she does. */
  over(view: HudView | null, lang: Language): HudView | null {
    const line = this.#waiting.at(-1);
    if (!view || line === undefined || view.work?.length || view.ring === "asking") return view;
    return {
      ...view,
      ring: "working",
      line: view.ring === "rest" ? erisText(lang, "island.working") : view.line,
      work: [{ what: firstLine(line) }],
    };
  }
}
