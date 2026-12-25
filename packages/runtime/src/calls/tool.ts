/**
 * Eris's tool to call somebody for the person (ADR 0966), `desk.eris.call`: the brain reads the
 * person's words and finds the number; the desk asks, calls, talks and puts the booking in the
 * calendar by its own rules (`caller.ts`). It answers with the sentence to say. A call that goes on
 * past a turn's patience answers that it does, and the desk tells the end itself.
 */
import type { AgentSpec, Commands } from "../commands";
import type { ShellCtx } from "../shell/context";
import type { Caller, Outcome, Stage } from "./caller";
import { LANGS, readErrand, words } from "./errand";

export const CALL = "desk.eris.call";
export const HANG_UP = "desk.eris.call.end";
/** The brain's turn waits this long. */
export const TOOL_MS = 150_000;
const FIND = "desk.contacts.find";

export const CALL_TOOL: AgentSpec = {
  description: `Call a place or a person on the telephone for the person, from the person's own number, and talk there for them: "소담 토요일 저녁 7시 네 명 예약해 줘", "call the dentist and ask when they open". Use it when something is settled by phone; use another way where there is one the person prefers. First call it without number: the desk shows that you look for it and answers with what the contacts have, or that you should find it. Find the number on the place's own page or a map (endue.search.web, endue.web.read), the branch the person means, then call it again with number and from. Never guess a number. The desk asks the person whether it may call, says first that you are an AI, asks the person when there is something to decide, reads the booking back and puts it in the calendar: do none of that yourself. want: all the person wished, in a sentence ("a room if there is one"). first: the first request as you say it on the phone, short, in lang. tell: only what may be told when they ask, such as the name for the booking; leave out what the person did not say. It answers { called, say }: say "say" word for word and nothing else. state "calling" means that the call goes on and the desk tells the end itself: say nothing. Never for an emergency: tell the person to call themselves.`,
  args: {
    type: "object",
    properties: {
      who: { type: "string", maxLength: 40, description: "Its name as people say it: 소담." },
      where: { type: "string", maxLength: 40, description: "Where it is, in a word: 을지로." },
      number: { type: "string", maxLength: 40, description: "The telephone number, as found." },
      from: { type: "string", maxLength: 60, description: "Where the number was found." },
      lang: { type: "string", enum: [...LANGS], description: "The language they speak there." },
      want: { type: "string", maxLength: 400 },
      first: { type: "string", maxLength: 200 },
      booking: {
        type: "object",
        properties: {
          date: { type: "string", description: "YYYY-MM-DD" },
          time: { type: "string", description: "HH:MM, 24 hours" },
          people: { type: "integer", minimum: 1, maximum: 200 },
          name: { type: "string", maxLength: 40, description: "In whose name." },
        },
        required: ["date", "time"],
        additionalProperties: false,
        description: "Only for a booking.",
      },
      title: { type: "string", maxLength: 60, description: "What it is for: 연말 모임." },
      tell: { type: "array", items: { type: "string", maxLength: 120 }, maxItems: 8 },
    },
    required: ["who", "want", "first"],
    additionalProperties: false,
  },
};

export const HANG_UP_TOOL: AgentSpec = {
  description: "Hang up the telephone call you make for the person now (desk.eris.call).",
  args: { type: "object", properties: {}, additionalProperties: false },
};

export interface ToolDeps {
  ctx: Pick<ShellCtx, "store" | "ticker" | "wall">;
  commands: Pick<Commands, "has" | "run"> | undefined;
  caller: Pick<Caller, "find" | "refusal" | "run" | "stop">;
  tell(line: string, problem: boolean): void;
}

/** The key of her task that calls the tool now: the call is part of it, for the panel. */
const taskOf = (store: ToolDeps["ctx"]["store"]): number | undefined =>
  store.get().erisTasks.findLast((t) => t.state === "running" && t.command === CALL)?.key;

/** The numbers the contacts have for `who`. */
async function inContacts(
  commands: ToolDeps["commands"],
  who: string,
): Promise<{ name: string; phone: string }[]> {
  if (!commands?.has(FIND)) return [];
  const answer = await Promise.resolve(commands.run(FIND, { text: who, limit: 5 })).catch(
    () => undefined,
  );
  const people = (answer as { people?: unknown } | undefined)?.people;
  return (Array.isArray(people) ? people : []).flatMap((one) => {
    const { name, phones } = (one ?? {}) as { name?: unknown; phones?: unknown };
    return (Array.isArray(phones) ? phones : []).flatMap((phone) => {
      const value = words(typeof phone === "string" ? phone : phone?.value, 40);
      return typeof name === "string" && value ? [{ name: words(name, 60), phone: value }] : [];
    });
  });
}

/** Run the tool with what the brain gave. */
export async function call(deps: ToolDeps, args: unknown): Promise<unknown> {
  const { ctx, commands, caller, tell } = deps;
  const errand = readErrand(args, ctx.store.get().lang, ctx.wall());
  const task = taskOf(ctx.store);
  const look = await caller.refusal(errand.number);
  if ("say" in look) return { called: false, say: look.say };
  if (!errand.number) {
    caller.find(errand, task);
    const contacts = await inContacts(commands, errand.who);
    const why = contacts.length
      ? "If one of these is it, call the tool again with its number and from. Else find the number on the web."
      : "Find the number on the web, then call the tool again with number and from.";
    return { called: false, needsNumber: true, ...(contacts.length ? { contacts } : {}), why };
  }

  let stage: Stage = "consent";
  let stop = () => {};
  const later = new Promise<"later">((resolve) => {
    stop = ctx.ticker.after(TOOL_MS, () => resolve("later"));
  });
  // The person stopped the task it is for: so ends the call.
  const watch = ctx.store.watch(
    (s) => task !== undefined && s.erisTasks.find((t) => t.key === task)?.state === "stopped",
    (stopped) => void (stopped && caller.stop()),
  );
  const outcome: Promise<Outcome> = caller
    .run(errand, look.fact, {
      ...(task === undefined ? {} : { task }),
      stage: (now) => {
        stage = now;
      },
    })
    .finally(watch);
  const first = await Promise.race([outcome, later]);
  stop();
  if (first !== "later") return first;
  if (stage === "consent") {
    caller.stop();
    return { called: false, state: "unanswered", why: "The person did not say whether to call." };
  }
  void outcome.then((late) => tell(late.say, !late.called));
  return { called: true, state: "calling", say: "" };
}
