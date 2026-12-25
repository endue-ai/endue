/**
 * Eris's tool to make an appointment with a friend (ADR 0963), `desk.eris.friend.meet`: the brain
 * reads the person's words (who, what, which days) and the desk does the rest by its own rules
 * (`asker.ts`). It answers with the sentence to say. When a person has yet to answer it answers
 * that, and the desk tells the end itself; a brain's turn does not wait on a friend's evening.
 */
import type { FriendMeetWhat, FriendsStatus } from "@endue-ai/bridge";
import type { AgentSpec } from "../commands";
import type { ShellCtx } from "../shell/context";
import type { Asker, Outcome, Plan, Stage } from "./asker";
import { friendsText } from "./copy";
import type { Diary } from "./diary";
import { type Link, named, who } from "./link";
import { at, DAYS_MOST, dayOf, daysFrom, freeIn, type Hours, type Span, USUAL } from "./windows";

export const MEET = "desk.eris.friend.meet";
/** The brain's turn waits this long in all, and this long for the friend once the person said yes. */
export const TOOL_MS = 150_000;
export const FRIEND_MS = 45_000;

const WHATS = Object.keys(USUAL) as FriendMeetWhat[];
const TIME = { type: "string", pattern: "^\\d{2}:\\d{2}$" };

export const MEET_TOOL: AgentSpec = {
  description: `Make an appointment with a friend of the person's whose Eris is connected with this one: "지민이랑 다음 주에 저녁 약속 잡아 줘", "find an evening with Sam". The desk asks the person whether it may ask that Eris, the two Erises find a time both are free, both people are asked, and it goes in both calendars once both said yes. Only free times go across. Call it at once, without reading the calendar first and without asking the person what they left out: the desk asks what it needs. For "next week" give Monday to Sunday, or Monday to Friday where they mean working days. Leave hours, minutes and place out unless the person said them. It answers { made, say }: say "say" word for word and nothing else. others are further times that suit both: when it was not made, offer the first, and on a yes call it again with that day in from and to and that time in hours. state "waiting" means a person has yet to answer and the desk tells the end itself: say only "say", if there is one. noFriend means that nobody connected has that name; friends are the names there are.`,
  args: {
    type: "object",
    properties: {
      friend: { type: "string", maxLength: 60, description: "The friend's name, as said." },
      what: { type: "string", enum: WHATS },
      from: { type: "string", description: "The first day, YYYY-MM-DD." },
      to: { type: "string", description: `The last day, ${DAYS_MOST} days at most.` },
      hours: {
        type: "object",
        properties: { from: TIME, to: TIME },
        required: ["from"],
        additionalProperties: false,
        description: "Between which hours; from alone is the hour it starts.",
      },
      minutes: { type: "integer", minimum: 10, maximum: 720 },
      place: { type: "string", maxLength: 60 },
    },
    required: ["friend", "what", "from"],
    additionalProperties: false,
  },
};

export interface MeetArgs {
  friend: string;
  what: FriendMeetWhat;
  from: number;
  to: number;
  hours: Hours;
  minutes: number;
  place?: string;
}

const minutesOf = (value: unknown): number | undefined => {
  const parts = typeof value === "string" ? /^(\d{2}):(\d{2})$/u.exec(value) : null;
  if (!parts) return undefined;
  const [hour, minute] = [Number(parts[1]), Number(parts[2])];
  return hour <= 24 && minute < 60 ? hour * 60 + minute : undefined;
};

/** What the brain gave, read; it hears what is wrong with it. */
export function readMeet(args: unknown): MeetArgs {
  const given = (args ?? {}) as Record<string, unknown>;
  const word = (key: string) => {
    const value = given[key];
    return typeof value === "string" ? value.replace(/\s+/gu, " ").trim() : "";
  };
  const friend = word("friend");
  if (!friend) throw new Error("Name the friend.");
  const what = WHATS.find((w) => w === given.what);
  if (!what) throw new Error(`what is one of ${WHATS.join(", ")}.`);
  const from = dayOf(word("from"));
  if (from === undefined) throw new Error("from is a day, such as 2026-12-30.");
  const to = given.to === undefined ? from : dayOf(word("to"));
  if (to === undefined || to < from) throw new Error("to is a day, not before from.");
  if (daysFrom(from, to).at(-1) !== to) throw new Error(`Look at ${DAYS_MOST} days at most.`);
  const usual = USUAL[what];
  const asked = Number(given.minutes);
  const minutes = Number.isInteger(asked) && asked >= 10 && asked <= 720 ? asked : usual.minutes;
  const said = given.hours as { from?: unknown; to?: unknown } | undefined;
  const start = minutesOf(said?.from);
  if (said !== undefined && start === undefined) throw new Error("hours.from is a time: 19:00.");
  const end = minutesOf(said?.to);
  const hours =
    start === undefined
      ? { from: usual.from, to: Math.max(usual.to, usual.from + minutes) }
      : { from: start, to: Math.max(end ?? 0, start + minutes) };
  const place = [...word("place").replace(/[*_`<>[\]]/gu, "")].slice(0, 60).join("");
  return { friend, what, from, to, hours, minutes, ...(place ? { place } : {}) };
}

export interface ToolDeps {
  ctx: Pick<ShellCtx, "store" | "ticker" | "wall">;
  link: Pick<Link, "status">;
  diary: Pick<Diary, "busy">;
  asker: Pick<Asker, "run" | "giveUp">;
  tell(line: string, problem: boolean): void;
}

const clock = (at: number) => {
  const time = new Date(at);
  const two = (n: number) => String(n).padStart(2, "0");
  const day = `${time.getFullYear()}-${two(time.getMonth() + 1)}-${two(time.getDate())}`;
  return `${day}T${two(time.getHours())}:${two(time.getMinutes())}`;
};

/** The key of her task that calls the tool now: the exchange is part of it, for the panel. */
const taskOf = (store: ToolDeps["ctx"]["store"]): number | undefined =>
  store.get().erisTasks.findLast((t) => t.state === "running" && t.command === MEET)?.key;

/** Whom `said` names among the friends, or what the brain is told instead. */
export function friendOf(status: FriendsStatus, said: string) {
  const friends = status.friends.map((f) => f.name);
  const where = "Friends are connected in Settings > Connections > Friends (desk.settings.open).";
  if (status.state === "off")
    return { noFriend: true, friends, why: `Friends are turned off. ${where}` };
  const found = named(status.friends, said);
  if (found.length === 0)
    return { noFriend: true, friends, why: `No connected friend is called ${said}. ${where}` };
  const [one, more] = found;
  if (more) return { which: found.map(who), why: "Ask the person which." };
  return one as FriendsStatus["friends"][number];
}

/** Run the tool with what the brain gave. */
export async function meet(deps: ToolDeps, args: unknown): Promise<unknown> {
  const { ctx, link, diary, asker, tell } = deps;
  const asked = readMeet(args);
  const { what, minutes, hours, from, to, place } = asked;
  const { lang } = ctx.store.get();
  const friend = friendOf(await link.status(), asked.friend);
  if (!("id" in friend)) return { made: false, ...friend };
  const { name } = friend;
  const days = daysFrom(from, to);
  const busy = await diary.busy({ start: at(from, hours.from), end: at(to, hours.to) });
  if (!busy)
    return { made: false, why: "The calendar may not be read: the person did not allow it." };
  const free: Span[] = freeIn(days, { hours, minutes }, busy, ctx.wall());
  if (free.length === 0)
    return { made: false, why: `The person is not free then for ${minutes} minutes.` };

  const plan: Plan = { friend, what, minutes, free, asked: { from, to } };
  const task = taskOf(ctx.store);
  let stage: Stage = "consent";
  let stop = () => {};
  const later = new Promise<"later">((resolve) => {
    stop = () => resolve("later");
  });
  const patience = [ctx.ticker.after(TOOL_MS, stop)];
  const outcome: Promise<Outcome> = asker.run(place ? { ...plan, place } : plan, {
    ...(task === undefined ? {} : { task }),
    stage: (now) => {
      stage = now;
      if (now === "friend") patience.push(ctx.ticker.after(FRIEND_MS, stop));
    },
  });
  const first = await Promise.race([outcome, later]);
  for (const off of patience) off();
  if (first !== "later") {
    const { made, say, others = [] } = first;
    return { made, say, ...(others.length ? { others: others.map((o) => clock(o.start)) } : {}) };
  }
  if (stage === "consent") {
    asker.giveUp();
    return { made: false, state: "unanswered", why: "The person did not say whether to ask." };
  }
  // The brain's turn ends here; the desk tells what comes of it.
  void outcome.then((late) => tell(late.say, !late.made));
  const say = stage === "friend" ? friendsText(lang, "waiting", { name }) : "";
  return { made: false, state: "waiting", say };
}
