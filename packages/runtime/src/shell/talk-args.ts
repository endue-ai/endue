/**
 * A command's arguments, asked on the talk line one at a time (ADR 0755), as the palette's window
 * asked them (`apps/palette/ui/args.js`): the `required` properties of its argsSchema, in
 * order, each free text or a pick of the values the schema declares (`enum`, or true and false).
 * Enter answers one and moves on; on the last the command runs with them, each read as its
 * schema's type. Escape steps back one, then out. Without a DOM.
 */

export interface ArgQuestion {
  name: string;
  title: string;
  type: string;
  /** The values it takes, when the schema lists them; free text without. */
  pick: string[] | null;
}

export interface Asking {
  id: string;
  label: string;
  questions: ArgQuestion[];
  at: number;
  values: Record<string, unknown>;
}

/** Why an answer does not read as its question's type, in the desk's words. */
export type Why =
  | { key: "askInteger" | "askNumber" | "askText"; title: string }
  | { key: "askPick"; title: string; choices: string };

const object = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** The questions a command asks before it runs: its schema's required properties, in order. */
export function questions(schema: unknown): ArgQuestion[] {
  if (!object(schema) || !Array.isArray(schema.required)) return [];
  const props = object(schema.properties) ? schema.properties : {};
  return schema.required
    .filter((name): name is string => typeof name === "string")
    .map((name) => {
      const prop = object(props[name]) ? (props[name] as Record<string, unknown>) : {};
      const type = typeof prop.type === "string" ? prop.type : "string";
      const pick = Array.isArray(prop.enum)
        ? prop.enum.map(String)
        : type === "boolean"
          ? ["true", "false"]
          : null;
      const title =
        typeof prop.title === "string"
          ? prop.title
          : typeof prop.description === "string"
            ? prop.description
            : name;
      return { name, title, type, pick };
    });
}

/** Asking a command's arguments from the first. */
export function start(command: { id: string; label: string; argsSchema?: unknown }): Asking {
  return {
    id: command.id,
    label: command.label,
    questions: questions(command.argsSchema),
    at: 0,
    values: {},
  };
}

/** An answer as its question's type, or why it does not read as one. */
function read(question: ArgQuestion, text: string): { value: unknown } | { why: Why } {
  const typed = text.trim();
  const { title } = question;
  if (question.type === "integer" || question.type === "number") {
    const n = Number(typed);
    const whole = question.type === "integer";
    if (typed === "" || !Number.isFinite(n) || (whole && !Number.isInteger(n)))
      return { why: { key: whole ? "askInteger" : "askNumber", title } };
    return { value: n };
  }
  if (question.type === "boolean") return { value: typed === "true" };
  if (question.pick && !question.pick.includes(typed))
    return { why: { key: "askPick", title, choices: question.pick.join(", ") } };
  if (typed === "") return { why: { key: "askText", title } };
  return { value: question.pick ? typed : text };
}

export type Step =
  | { asking: Asking; why?: Why; run?: undefined }
  | { run: string; args: Record<string, unknown> };

/**
 * The answer to the question asked now: the next question, the command to run with every answer
 * once the last is given, or the same question again saying why.
 */
export function answer(asking: Asking, text: string): Step {
  const question = asking.questions[asking.at];
  if (!question) return { run: asking.id, args: { ...asking.values } };
  const got = read(question, text);
  if ("why" in got) return { asking, why: got.why };
  const values = { ...asking.values, [question.name]: got.value };
  if (asking.at + 1 >= asking.questions.length) return { run: asking.id, args: values };
  return { asking: { ...asking, at: asking.at + 1, values } };
}

/** Escape: the question before, its answer kept, or null on the first (out of the questions). */
export function back(asking: Asking): Asking | null {
  if (asking.at === 0) return null;
  const at = asking.at - 1;
  const kept = new Set(asking.questions.slice(0, at + 1).map((q) => q.name));
  const values = Object.fromEntries(Object.entries(asking.values).filter(([key]) => kept.has(key)));
  return { ...asking, at, values };
}

/** The answer given before to the question asked now, to change or keep (stepping back). */
export function given(asking: Asking): string {
  const question = asking.questions[asking.at];
  const value = question ? asking.values[question.name] : undefined;
  return value === undefined || question?.pick ? "" : String(value);
}
