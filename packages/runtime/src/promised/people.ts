/**
 * Whom a call is with, and whom a promise goes to (ADR 0951): the calendar's event that is on now
 * says who else is in it, and a name the call gave is looked up among them first, then in the
 * person's contacts. A name that fits two people, or nobody, goes to no one: what is prepared then
 * stays a draft and says that it needs someone to go to. Nothing guesses an address.
 */
import type { EventItem, PersonRef } from "@endue-ai/bridge";
import type { Commands } from "../commands";
import type { Reads } from "../feed/reads";

const FIND = "desk.contacts.find";
/** How long before its start and after its end an event still is the call's. */
const SLACK_MS = 15 * 60_000;
const MOST = 20;

/** The call as the calendar has it. */
export interface Meeting {
  title: string;
  /** The others in it, the person left out by the calendar. */
  others: PersonRef[];
  /** The computer's calendar it is in, by id: a meeting agreed to in the call goes there too. */
  calendar?: string;
}

const CALENDAR = "desk.calendar";
const calendarOf = ({ source, raw }: EventItem): string | undefined => {
  const id = source.connector === CALENDAR && (raw as { calendarId?: unknown } | undefined);
  return id && typeof id.calendarId === "string" ? id.calendarId : undefined;
};

/** The event on now with others in it: the one that began nearest to now. */
export async function meetingNow(
  reads: Pick<Reads, "allowed" | "query">,
  now: number,
): Promise<Meeting | undefined> {
  if (!(await reads.allowed("event"))) return undefined;
  const iso = (ms: number) => new Date(ms).toISOString();
  const events = await reads
    .query<EventItem>("event", {
      where: [
        { field: "start", op: "lte", value: iso(now + SLACK_MS) },
        { field: "end", op: "gte", value: iso(now - SLACK_MS) },
      ],
      sort: [{ field: "start", dir: "desc" }],
      limit: MOST,
    })
    .catch(() => []);
  const far = (event: EventItem) => Math.abs(Date.parse(event.start) - now);
  const near = events
    .filter((event) => !event.allDay && (event.attendees?.length ?? 0) > 0)
    .sort((a, b) => far(a) - far(b))[0];
  const calendar = near && calendarOf(near);
  return (
    near && {
      title: near.title,
      others: near.attendees ?? [],
      ...(calendar ? { calendar } : {}),
    }
  );
}

/** The computer's calendar the person's latest events are in, for a call no event names. */
export async function usualCalendar(
  reads: Pick<Reads, "allowed" | "query">,
): Promise<string | undefined> {
  if (!(await reads.allowed("event"))) return undefined;
  const events = await reads
    .query<EventItem>("event", { sort: [{ field: "updatedAt", dir: "desc" }], limit: MOST })
    .catch(() => []);
  return events.map(calendarOf).find(Boolean);
}

/** The name to call `person` by: theirs, or their address before its `@`. */
export const nameOf = (person: PersonRef): string =>
  person.name?.trim() || (person.email?.split("@")[0] ?? "");

/** The one other person of a call of two; undefined in a call of more. */
export function onlyOther(meeting: Meeting | undefined): string | undefined {
  const [one, more] = meeting?.others ?? [];
  // Their first name where it has a space, as a subtitle has little room; a Korean one whole.
  return one && !more ? nameOf(one).split(/\s+/u)[0] || undefined : undefined;
}

const bare = (name: string) =>
  name
    .toLocaleLowerCase()
    .replace(/(?:님|씨|さん|様|先生|女士)$/u, "")
    .replace(/[\s.\-_]+/gu, "");

/** Whether `said`, a name as a call says it, names `person`: the whole name or one part of it. */
export function fits(said: string, person: PersonRef): boolean {
  const wanted = bare(said);
  if (wanted.length < 2) return false;
  const name = nameOf(person);
  return bare(name) === wanted || name.split(/[\s.\-_]+/u).some((part) => bare(part) === wanted);
}

const addressOf = (value: unknown): string | undefined => {
  const email = typeof value === "string" ? value : (value as { value?: unknown } | null)?.value;
  return typeof email === "string" && /^[^@\s]+@[^@\s]+$/u.test(email) ? email : undefined;
};

/** The one person of the contacts `said` names, with an address; none when two fit. */
async function inContacts(
  commands: Pick<Commands, "has" | "run">,
  said: string,
): Promise<PersonRef | undefined> {
  if (!commands.has(FIND)) return undefined;
  const answer = await Promise.resolve(commands.run(FIND, { text: said, limit: 5 })).catch(
    () => undefined,
  );
  const people = (answer as { people?: unknown } | undefined)?.people;
  const found = (Array.isArray(people) ? people : []).flatMap((one): PersonRef[] => {
    const { name, emails } = (one ?? {}) as { name?: unknown; emails?: unknown };
    const email = (Array.isArray(emails) ? emails : []).map(addressOf).find(Boolean);
    return typeof name === "string" && email && fits(said, { name }) ? [{ name, email }] : [];
  });
  return found.length === 1 ? found[0] : undefined;
}

/**
 * Whom a promise goes to: the person `said` names, in the call or the contacts; without a name,
 * everyone else in the call. Only those with an address, so empty where it can go to no one.
 */
export async function goesTo(
  commands: Pick<Commands, "has" | "run">,
  meeting: Meeting | undefined,
  said: string | undefined,
): Promise<PersonRef[]> {
  const others = meeting?.others ?? [];
  if (!said) return others.filter((p) => p.email);
  const named = others.filter((p) => fits(said, p));
  if (named.length > 1) return [];
  const [one] = named;
  if (one?.email) return [one];
  const known = await inContacts(commands, one ? nameOf(one) : said);
  return known ? [known] : [];
}
