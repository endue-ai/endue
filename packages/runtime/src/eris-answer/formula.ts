/**
 * A formula of her answer (ADR 0889): text that starts with "=" over the names of the answer's
 * sliders and steppers ("=monthly * months"), read into a tree and worked out here. It is
 * arithmetic, comparisons and a few named functions over numbers; nothing in it runs as code, and
 * a name it does not know, a division by zero or a result too large is no number (NaN), which
 * the parts show as a dash. Pure.
 */
export const FORMULA = { length: 160, depth: 24, cached: 256 };

export type Env = Readonly<Record<string, number>>;

export interface Formula {
  /** The names it reads, each once. */
  names: string[];
  /** Its value over `env`; NaN when it has none. */
  of(env: Env): number;
}

type Node =
  | { kind: "number"; value: number }
  | { kind: "name"; name: string }
  | { kind: "call"; name: string; args: Node[] }
  | { kind: "op"; op: string; a: Node; b: Node }
  | { kind: "minus"; a: Node };

const round = (x: number, digits = 0) => {
  const places = 10 ** Math.min(Math.max(Math.trunc(digits), 0), 10);
  return Math.round(x * places) / places;
};

/** The functions a formula may call, with how many arguments each takes. */
export const FUNCTIONS: Record<
  string,
  { least: number; most: number; run(...a: number[]): number }
> = {
  min: { least: 1, most: 8, run: (...a) => Math.min(...a) },
  max: { least: 1, most: 8, run: (...a) => Math.max(...a) },
  round: { least: 1, most: 2, run: round },
  floor: { least: 1, most: 1, run: Math.floor },
  ceil: { least: 1, most: 1, run: Math.ceil },
  abs: { least: 1, most: 1, run: Math.abs },
  sqrt: { least: 1, most: 1, run: Math.sqrt },
  if: { least: 3, most: 3, run: (test, then, otherwise) => (test !== 0 ? then : otherwise) },
};

/** The function called `name`: its own entry, never what an object is born with (toString). */
const known = (name: string) => (Object.hasOwn(FUNCTIONS, name) ? FUNCTIONS[name] : undefined);

const OPS: Record<string, (a: number, b: number) => number> = {
  "+": (a, b) => a + b,
  "-": (a, b) => a - b,
  "*": (a, b) => a * b,
  "/": (a, b) => (b === 0 ? Number.NaN : a / b),
  "%": (a, b) => (b === 0 ? Number.NaN : a % b),
  "^": (a, b) => a ** b,
  "<": (a, b) => Number(a < b),
  ">": (a, b) => Number(a > b),
  "<=": (a, b) => Number(a <= b),
  ">=": (a, b) => Number(a >= b),
  "==": (a, b) => Number(a === b),
  "!=": (a, b) => Number(a !== b),
};

const TOKEN = /\s*(?:(\d+(?:\.\d+)?|\.\d+)|([A-Za-z][A-Za-z0-9_]*)|(<=|>=|==|!=|[-+*/%^()<>,]))/y;

/** Whether `value` is a formula: text that starts with "=". */
export const isFormula = (value: unknown): value is string =>
  typeof value === "string" && value.startsWith("=");

/** A name a slider, a stepper or a chart's range may take: a word of letters, digits and _. */
export const isName = (value: unknown): value is string =>
  typeof value === "string" && /^[A-Za-z][A-Za-z0-9_]{0,23}$/.test(value) && !known(value);

function parse(text: string): Node {
  const source = text.slice(1);
  if (text.length > FORMULA.length) throw new Error(`is longer than ${FORMULA.length} characters.`);
  const tokens: Array<{ number?: number; name?: string; sign?: string; at: number }> = [];
  TOKEN.lastIndex = 0;
  while (TOKEN.lastIndex < source.length) {
    const at = TOKEN.lastIndex;
    const found = TOKEN.exec(source);
    if (!found) {
      if (!source.slice(at).trim()) break;
      throw new Error(
        `has "${source.slice(at).trim().slice(0, 12)}", which is not part of a formula.`,
      );
    }
    const [, number, name, sign] = found;
    if (number !== undefined) tokens.push({ number: Number(number), at });
    else if (name !== undefined) tokens.push({ name, at });
    else if (sign !== undefined) tokens.push({ sign, at });
  }
  let next = 0;
  const peek = () => tokens[next]?.sign;
  const take = (sign: string) => {
    if (peek() !== sign) return false;
    next += 1;
    return true;
  };
  const binary = (signs: readonly string[], operand: (depth: number) => Node, depth: number) => {
    let node = operand(depth);
    for (let sign = peek(); sign && signs.includes(sign); sign = peek()) {
      next += 1;
      node = { kind: "op", op: sign, a: node, b: operand(depth) };
    }
    return node;
  };
  const deeper = (depth: number) => {
    if (depth > FORMULA.depth) throw new Error("is nested too deep.");
    return depth + 1;
  };
  const compare = (depth: number): Node => {
    const a = sum(deeper(depth));
    const sign = peek();
    if (!sign || !["<", ">", "<=", ">=", "==", "!="].includes(sign)) return a;
    next += 1;
    return { kind: "op", op: sign, a, b: sum(depth + 1) };
  };
  const sum = (depth: number): Node => binary(["+", "-"], term, depth);
  const term = (depth: number): Node => binary(["*", "/", "%"], unary, depth);
  const unary = (depth: number): Node => {
    if (take("-")) return { kind: "minus", a: unary(deeper(depth)) };
    const base = atom(depth);
    // 2 ^ 3 ^ 2 is 2 ^ (3 ^ 2), and -2 ^ 2 is -(2 ^ 2).
    return take("^") ? { kind: "op", op: "^", a: base, b: unary(deeper(depth)) } : base;
  };
  const atom = (depth: number): Node => {
    const token = tokens[next];
    if (!token) throw new Error("ends where a number or a name is expected.");
    next += 1;
    if (token.number !== undefined) return { kind: "number", value: token.number };
    if (token.sign === "(") {
      const inner = compare(depth);
      if (!take(")")) throw new Error("has a ( that is not closed.");
      return inner;
    }
    if (token.name === undefined)
      throw new Error(`has "${token.sign}" where a number or a name is expected.`);
    if (!take("(")) {
      if (known(token.name)) throw new Error(`calls ${token.name} without ( ).`);
      return { kind: "name", name: token.name };
    }
    const called = known(token.name);
    if (!called)
      throw new Error(
        `calls ${token.name}, which is not one of ${Object.keys(FUNCTIONS).join(", ")}.`,
      );
    const args: Node[] = [];
    if (!take(")")) {
      do args.push(compare(depth));
      while (take(","));
      if (!take(")")) throw new Error(`has a ${token.name}( that is not closed.`);
    }
    if (args.length < called.least || args.length > called.most)
      throw new Error(
        `gives ${token.name} ${args.length} values; it takes ${called.least === called.most ? called.least : `${called.least} to ${called.most}`}.`,
      );
    return { kind: "call", name: token.name, args };
  };
  if (tokens.length === 0) throw new Error("is empty after its =.");
  const tree = compare(0);
  const left = tokens[next];
  if (left) throw new Error(`has "${left.sign ?? left.name ?? left.number}" after its end.`);
  return tree;
}

function namesIn(node: Node, into: Set<string>): Set<string> {
  if (node.kind === "name") into.add(node.name);
  else if (node.kind === "call") for (const arg of node.args) namesIn(arg, into);
  else if (node.kind === "op") namesIn(node.b, namesIn(node.a, into));
  else if (node.kind === "minus") namesIn(node.a, into);
  return into;
}

function evaluate(node: Node, env: Env): number {
  switch (node.kind) {
    case "number":
      return node.value;
    case "name":
      return Object.hasOwn(env, node.name) ? Number(env[node.name]) : Number.NaN;
    case "minus":
      return -evaluate(node.a, env);
    case "op": {
      const run = Object.hasOwn(OPS, node.op) ? OPS[node.op] : undefined;
      return run ? run(evaluate(node.a, env), evaluate(node.b, env)) : Number.NaN;
    }
    case "call": {
      const args = node.args.map((arg) => evaluate(arg, env));
      // A function over no number is none, but `if` reads only the side its test picks.
      if (node.name === "if") {
        const [test, then, otherwise] = args;
        if (test === undefined || Number.isNaN(test)) return Number.NaN;
        return (test !== 0 ? then : otherwise) ?? Number.NaN;
      }
      return args.some(Number.isNaN) ? Number.NaN : (known(node.name)?.run(...args) ?? Number.NaN);
    }
  }
}

const cache = new Map<string, Formula>();

/** The formula `text` ("=a * b") says, or an Error that says what is wrong with it. */
export function formulaOf(text: string): Formula {
  const kept = cache.get(text);
  if (kept) return kept;
  const tree = parse(text);
  const formula: Formula = {
    names: [...namesIn(tree, new Set())],
    of: (env) => {
      const value = evaluate(tree, env);
      return Number.isFinite(value) ? value : Number.NaN;
    },
  };
  if (cache.size >= FORMULA.cached) cache.clear();
  cache.set(text, formula);
  return formula;
}

/** A number as it stands, or a formula's value over `env`; NaN for neither. */
export function numberOf(value: unknown, env: Env): number {
  if (typeof value === "number") return Number.isFinite(value) ? value : Number.NaN;
  if (!isFormula(value)) return Number.NaN;
  try {
    return formulaOf(value).of(env);
  } catch {
    return Number.NaN;
  }
}
