/**
 * Eris's promises as commands (ADR 0650): `desk.promise.add`, `list`, `cancel` and `postpone`, the
 * desk's own, and her tools, so the brain keeps the promises a line asks for that the local reader
 * does not read (another language, "this", a file). Settings lists and cancels through them too.
 */
import type { Language } from "@endue-ai/bridge";
import type { Commands } from "../commands";
import { dueText, labelOf, promiseText } from "./copy";
import type { Keeper } from "./keeper";
import { MINUTE, PLEDGE_EVENTS, type Pledge, type PledgeInput } from "./types";
import type { DayTimes } from "./when";
import { whenOf } from "./when";

export const ADD = "desk.promise.add";
export const LIST = "desk.promise.list";
export const CANCEL = "desk.promise.cancel";
export const POSTPONE = "desk.promise.postpone";

export interface PromiseCommandDeps {
  keeper: Keeper;
  now(): number;
  lang(): Language;
  times(): DayTimes;
}

const record = (value: unknown): Record<string, unknown> =>
  value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
const str = (value: unknown, max: number): string =>
  typeof value === "string" ? value.trim().slice(0, max) : "";

/** A promise as her tools and Settings see it. */
export function shown(p: Pledge, now: number) {
  return {
    id: p.id,
    kind: p.kind,
    about: p.about,
    label: labelOf(p, now),
    when: dueText(p, now),
    state: p.state,
    due: p.at !== undefined ? new Date(p.at).toISOString() : null,
    ...(p.at !== undefined && p.state === "waiting"
      ? { left: Math.max(0, Math.round((p.at - now) / 1000)) }
      : {}),
    ...(p.on ? { on: p.on } : {}),
    ...(p.todo ? { todo: true } : {}),
  };
}

const ADD_ARGS = {
  type: "object",
  properties: {
    about: {
      type: "string",
      maxLength: 200,
      description:
        "What it is about, in a few of the person's words and in their language ('call mom', '빨래 꺼내기'). Write out what 'this' meant in the conversation.",
    },
    say: {
      type: "string",
      maxLength: 300,
      description:
        "The line Eris says when it is due, in the person's language. Leave out to build one from about.",
    },
    at: { type: "string", description: "When it is due: RFC 3339 with an offset." },
    inMinutes: { type: "number", exclusiveMinimum: 0, maximum: 527040 },
    when: {
      type: "string",
      maxLength: 80,
      description:
        "When, in the person's Korean or English words ('내일 아침', '3시', 'in 10 minutes'), read on this computer by the briefing's times.",
    },
    on: { enum: [...PLEDGE_EVENTS], description: "What to wait for instead of a time." },
    match: {
      type: "string",
      maxLength: 80,
      description:
        "run-end: words the run's title, agent or project hold. file: words the new file's name holds.",
    },
    path: {
      type: "string",
      maxLength: 1024,
      description: "file: the folder to watch, an absolute path.",
    },
    timer: { type: "boolean", description: "A timer that counts down on her HUD; give inMinutes." },
    todo: { type: "boolean", description: "Also save it to the OS Reminders, when connected." },
  },
  additionalProperties: false,
};

/** The input `args` asks for, or the key of the line that says what is missing. */
function inputOf(
  args: unknown,
  deps: PromiseCommandDeps,
): { input: PledgeInput; relative: boolean } | "refused.when" {
  const a = record(args);
  const now = deps.now();
  const lang = deps.lang();
  const about = str(a.about, 200);
  const say = str(a.say, 300);
  const on = PLEDGE_EVENTS.find((e) => e === a.on);
  const minutes = typeof a.inMinutes === "number" && a.inMinutes > 0 ? a.inMinutes : undefined;
  const parsed = typeof a.at === "string" ? Date.parse(a.at) : Number.NaN;
  const said = typeof a.when === "string" ? whenOf(a.when, now, deps.times()) : undefined;
  const at = Number.isFinite(parsed)
    ? parsed
    : minutes !== undefined
      ? now + minutes * MINUTE
      : said?.at;
  const relative = !Number.isFinite(parsed) && (minutes !== undefined || said?.relative === true);
  const timer = a.timer === true && at !== undefined;
  if (at === undefined && !on) return "refused.when";
  if (on === "file" && !str(a.path, 1024)) return "refused.when";
  const match = str(a.match, 80);
  const input: PledgeInput = {
    kind: timer ? "timer" : "reminder",
    about,
    lang,
    ...(say ? { say } : {}),
    ...(at !== undefined ? { at } : { on }),
    ...(timer ? { length: at - now } : {}),
    ...(match ? { match } : {}),
    ...(on === "file" ? { path: str(a.path, 1024) } : {}),
    ...(a.todo === true ? { todo: true } : {}),
  };
  return { input, relative };
}

export function definePromiseCommands(commands: Commands, deps: PromiseCommandDeps): () => void {
  const { keeper } = deps;
  const title = (key: "add" | "list" | "cancel" | "postpone") => () =>
    promiseText(deps.lang(), `command.${key}`);
  const offs = [
    commands.define(ADD, {
      title: title("add"),
      owner: "desk",
      keywords: ["remind", "reminder", "timer", "알림", "타이머", "약속", "알려줘"],
      run: async (args) => {
        const asked = inputOf(args, deps);
        if (typeof asked === "string") return { line: promiseText(deps.lang(), asked) };
        const { input, relative } = asked;
        const made = keeper.add(input, relative);
        if (!("pledge" in made)) return { refused: made.refused, line: made.line };
        const todo = input.todo ? await keeper.todo(made.pledge) : "";
        return {
          ...shown(made.pledge, deps.now()),
          line: todo ? `${made.line} ${todo}` : made.line,
        };
      },
      agent: {
        description:
          "Keep a promise to the person on this computer: Eris says it once, at a time (at, inMinutes or when) or when something happens (on: meeting-end, back, run-end, or file with path). timer counts down on her HUD. Use it for 'remind me', '알려줘', '타이머', 'tell me when'. The answer's line is what to tell the person.",
        args: ADD_ARGS,
      },
    }),
    commands.define(LIST, {
      title: title("list"),
      owner: "desk",
      keywords: ["reminders", "timers", "알림", "타이머", "약속"],
      run: () => ({ promises: keeper.book.waiting().map((p) => shown(p, deps.now())) }),
      agent: {
        description:
          "The promises Eris keeps on this computer: timers and reminders, each with its id, what it is about, its name and when it is due in the person's words, its due time (or the event it waits for) and the seconds left.",
        readOnly: true,
      },
    }),
    commands.define(CANCEL, {
      title: title("cancel"),
      owner: "desk",
      keywords: ["cancel", "timer", "reminder", "취소", "타이머", "알림"],
      run: (args) => {
        const a = record(args);
        const id = str(a.id, 40) || undefined;
        const kind = a.kind === "timer" || a.kind === "reminder" ? a.kind : undefined;
        const had = id ? keeper.book.get(id) : undefined;
        return { line: keeper.cancel({ id, kind }), ...(had ? { cancelled: had.id } : {}) };
      },
      agent: {
        description:
          "Cancel one of Eris's promises: by id from desk.promise.list, else the newest of kind, else the one last made or told.",
        args: {
          type: "object",
          properties: { id: { type: "string" }, kind: { enum: ["timer", "reminder"] } },
          additionalProperties: false,
        },
      },
    }),
    commands.define(POSTPONE, {
      title: title("postpone"),
      owner: "desk",
      keywords: ["snooze", "postpone", "미뤄", "연장"],
      run: (args) => {
        const a = record(args);
        const minutes = typeof a.minutes === "number" && a.minutes > 0 ? a.minutes : 10;
        const moved = keeper.postpone(minutes * MINUTE, str(a.id, 40) || undefined);
        return { line: moved.line, ...(moved.pledge ? shown(moved.pledge, deps.now()) : {}) };
      },
      agent: {
        description:
          "Put off one of Eris's promises by minutes: a told one is due again that long from now, a waiting one that long after its time.",
        args: {
          type: "object",
          properties: {
            id: { type: "string" },
            minutes: { type: "number", exclusiveMinimum: 0, maximum: 1440 },
          },
          required: ["minutes"],
          additionalProperties: false,
        },
      },
    }),
  ];
  return () => {
    for (const off of offs) off();
  };
}
