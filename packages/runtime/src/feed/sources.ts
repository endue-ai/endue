/**
 * Where Eris's feed looks (ADR 0625), each source behind its switch in Settings › Eris voice:
 * the calendar and the mail in the desk's index (`data.query`, data:read of that kind asked of the
 * core once, `reads.ts`; the question waits until the desk's start is over, so that the switches
 * say what the person set, and until the desk is clear, `clear.ts`; a no turns the source's switch
 * off, so no later start asks again, and turning it on asks once more), the computer's battery and disk as the core reads them (`system.state`,
 * while the System app is there; its command would wake the app and open its window, ADR 0782),
 * and the notices Usage and Traffic raise. Nothing here leaves the computer.
 */
import type { BridgeClient, EventItem, Language, MessageItem } from "@endue-ai/bridge";
import type { ShellCtx } from "../shell/context";
import { type AskedKind, allowedFor, readsOf } from "./reads";
import { BATTERY, batteryItem, DISK, diskItem, mailItem, meetingItem, noticeItem } from "./rules";
import { sourceKey } from "./settings";
import type { FeedItem, FeedSource } from "./types";

export const SYSTEM_STATE = "endue.system.state";
const MINUTE = 60_000;
/** The most unread messages one look at the mail reads. */
const MAIL_MOST = 1000;
/** How often each source is looked at. */
export const EVERY: Record<"calendar" | "mail" | "system", number> = {
  calendar: MINUTE,
  mail: 2 * MINUTE,
  system: 5 * MINUTE,
};

/** The sources that ask the person first, and what each reads. */
const ASKING = ["calendar", "mail"] as const;
type Asking = (typeof ASKING)[number];
const KIND_OF: Record<Asking, AskedKind> = { calendar: "event", mail: "message" };

type Ctx = Pick<ShellCtx, "store" | "wall" | "bridge" | "runtime">;

export interface SourceDeps {
  /** Whether a source's switch is on. */
  on(source: FeedSource): boolean;
  /** The meeting lead, in minutes. */
  lead(): number;
  /** Addresses whose mail is important. */
  vip(): string[];
  /** An item came, or changed. */
  take(item: FeedItem): void;
  /** What an item was about is over. */
  drop(key: string): void;
  /** Run `ask` once the desk's start is over and the desk is clear; answers what stops it. */
  onceClear(ask: () => void): () => void;
  /** Run `look` now and every `ms`; answers what stops it. */
  every(ms: number, look: () => void): () => void;
}

/** Start looking; answers what stops every source. */
export function watchSources(
  ctx: Ctx,
  core: Pick<BridgeClient, "call">,
  deps: SourceDeps,
): () => void {
  const lang = (): Language => ctx.store.get().lang;
  const reads = readsOf(core, lang);
  const query = reads.query;

  const { settings } = ctx.runtime;
  /** Whether `source` is on and the person lets her read its kind. */
  const may = async (source: Asking) =>
    deps.on(source) && (await allowedFor(reads, KIND_OF[source], settings));

  const calendar = async () => {
    if (!(await may("calendar"))) return;
    const now = ctx.wall();
    const lead = deps.lead();
    const events = await query<EventItem>("event", {
      where: [
        { field: "start", op: "gt", value: new Date(now - MINUTE).toISOString() },
        { field: "start", op: "lt", value: new Date(now + lead * MINUTE).toISOString() },
      ],
      sort: [{ field: "start", dir: "asc" }],
      limit: 10,
    });
    for (const event of events) {
      const item = meetingItem(event, now, lead, lang());
      if (item) deps.take(item);
    }
  };

  // Mail received since the feed last looked; the first look reaches an hour back.
  let since = ctx.wall() - 60 * MINUTE;
  const mail = async () => {
    if (!(await may("mail"))) return;
    const now = ctx.wall();
    // Every unread message since the last look is read, not its newest page: importance is read
    // from each one, and the next look starts where this one ended.
    const { items: messages } = await reads.queryMany<MessageItem>(
      "message",
      {
        where: [
          { field: "unread", op: "eq", value: true },
          { field: "receivedAt", op: "gt", value: new Date(since).toISOString() },
        ],
        sort: [{ field: "receivedAt", dir: "desc" }],
      },
      MAIL_MOST,
    );
    since = now;
    const vip = deps.vip();
    for (const message of messages) {
      const item = mailItem(message, vip, now, lang());
      if (item) deps.take(item);
    }
  };

  const system = async () => {
    if (!deps.on("system") || !ctx.runtime.commands.has(SYSTEM_STATE)) return;
    const state = await core.call("system.state", { scope: { permission: "system:read" } });
    if (!state?.power) return;
    const now = ctx.wall();
    const battery = batteryItem(state.power, now, lang());
    if (battery) deps.take(battery);
    else deps.drop(BATTERY);
    const disk = state.disk ? diskItem(state.disk, now, lang()) : undefined;
    if (disk) deps.take(disk);
    else deps.drop(DISK);
  };

  // A failed look waits for the next one; nothing is said about it.
  const quietly = (look: () => Promise<void>) => () => void look().catch(() => {});
  const offs = [
    deps.every(EVERY.system, quietly(system)),
    ctx.runtime.notices.onPushed?.((notice) => {
      const item = noticeItem(notice, ctx.wall(), lang());
      if (item && deps.on(item.source)) deps.take(item);
    }) ?? (() => {}),
  ];
  // The sources that ask the person start once the desk is clear, and go on whatever covers it.
  const waits = deps.onceClear(() => {
    const looks = { calendar: quietly(calendar), mail: quietly(mail) };
    for (const source of ASKING) offs.push(deps.every(EVERY[source], looks[source]));
    // Turned on after a no: the person wants it now, so the question comes at once.
    const changed = (keys: string[]) => {
      for (const source of ASKING) {
        if (!keys.includes(sourceKey(source)) || !deps.on(source)) continue;
        if (!reads.refused(KIND_OF[source])) continue;
        reads.askAgain(KIND_OF[source]);
        looks[source]();
      }
    };
    offs.push(settings.onChange(changed));
  });
  return () => {
    waits();
    for (const off of offs) off();
  };
}
