/**
 * A booking she made by phone, put in the person's calendar (ADR 0966): "소담 · 연말 모임", where it
 * is, and what it holds. Two hours, as a table is kept; nothing of the calendar is read but which one
 * the person uses.
 */
import type { BridgeClient, Language } from "@endue-ai/bridge";
import { readsOf } from "../feed/reads";
import { usualCalendar } from "../promised/people";
import type { ShellCtx } from "../shell/context";
import { type Booking, type Errand, startOf } from "./errand";
import { peopleSaid } from "./said";

const SAVE = "desk.calendar.save";
const LENGTH_MS = 2 * 3_600_000;

/** The booking as the calendar's change. */
export function eventOf(errand: Errand, booking: Booking, lang: Language) {
  const { who, where, title, number } = errand;
  const { people, name, note } = booking;
  const start = startOf(booking);
  const holds = [note, people && peopleSaid(lang, people), name].filter(Boolean).join(" · ");
  return {
    do: "add",
    title: title ? `${who} · ${title}` : who,
    start: new Date(start).toISOString(),
    end: new Date(start + LENGTH_MS).toISOString(),
    notes: [holds, number].filter(Boolean).join("\n"),
    ...(where ? { location: `${who}, ${where}` } : {}),
  };
}

/** Put it in; false when it did not go in. */
export async function save(
  ctx: Pick<ShellCtx, "store" | "runtime">,
  core: Pick<BridgeClient, "call">,
  errand: Errand,
  booking: Booking,
): Promise<boolean> {
  const { commands } = ctx.runtime;
  const lang = () => ctx.store.get().lang;
  const calendar = commands.has(SAVE) ? await usualCalendar(readsOf(core, lang)) : undefined;
  if (!calendar) return false;
  const change = eventOf(errand, booking, lang());
  return Promise.resolve(commands.run(SAVE, { calendar, changes: [change] })).then(
    () => true,
    () => false,
  );
}
