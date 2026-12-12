/**
 * Where Eris's feed looks (ADR 0625), each source behind its switch in Settings › Eris voice:
 * the calendar and the mail in the desk's index (`data.query`, data:read of that kind asked of the
 * core once with `perm.request`), the computer through `endue.system.state` (battery and disk), and the notices
 * Usage, Traffic and Fleet raise. Nothing here leaves the computer.
 */
import type {
  BridgeClient,
  EventItem,
  ItemKind,
  Language,
  MessageItem,
  SystemState,
} from "@endue-ai/bridge";
import type { ShellCtx } from "../shell/context";
import { feedText } from "./copy";
import { BATTERY, batteryItem, DISK, diskItem, mailItem, meetingItem, noticeItem } from "./rules";
import type { FeedItem, FeedSource } from "./types";

export const SYSTEM_STATE = "endue.system.state";
const MINUTE = 60_000;
/** How often each source is looked at. */
export const EVERY: Record<"calendar" | "mail" | "system", number> = {
  calendar: MINUTE,
  mail: 2 * MINUTE,
  system: 5 * MINUTE,
};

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
  // The person's answer to the one question per kind, for this run of the desk: data:read of the
  // events or the messages, asked of the core as the runtime, with why in the person's language.
  const asked = new Map<"calendar" | "mail", Promise<boolean>>();
  const allowed = (scope: "calendar" | "mail") => {
    let answer = asked.get(scope);
    if (!answer) {
      const kind: ItemKind = scope === "calendar" ? "event" : "message";
      answer = core
        .call("perm.request", {
          permission: { permission: "data:read", kinds: [kind] },
          reason: feedText(lang(), scope === "calendar" ? "ask.calendar" : "ask.mail"),
        })
        .then(
          ({ granted }) => granted,
          () => false,
        );
      asked.set(scope, answer);
    }
    return answer;
  };
  const query = async <T>(kind: ItemKind, query: object): Promise<T[]> => {
    const page = await core.call("data.query", {
      scope: { permission: "data:read", kinds: [kind] },
      query: { kinds: [kind], ...query },
    });
    return page.items.filter((item) => item.kind === kind) as T[];
  };

  const calendar = async () => {
    if (!deps.on("calendar") || !(await allowed("calendar"))) return;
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
    if (!deps.on("mail") || !(await allowed("mail"))) return;
    const now = ctx.wall();
    const messages = await query<MessageItem>("message", {
      where: [
        { field: "unread", op: "eq", value: true },
        { field: "receivedAt", op: "gt", value: new Date(since).toISOString() },
      ],
      sort: [{ field: "receivedAt", dir: "desc" }],
      limit: 20,
    });
    since = now;
    const vip = deps.vip();
    for (const message of messages) {
      const item = mailItem(message, vip, now, lang());
      if (item) deps.take(item);
    }
  };

  const system = async () => {
    if (!deps.on("system") || !ctx.runtime.commands.has(SYSTEM_STATE)) return;
    const state = (await ctx.runtime.commands.run(SYSTEM_STATE)) as SystemState | undefined;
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
    deps.every(EVERY.calendar, quietly(calendar)),
    deps.every(EVERY.mail, quietly(mail)),
    deps.every(EVERY.system, quietly(system)),
    ctx.runtime.notices.onPushed?.((notice) => {
      const item = noticeItem(notice, ctx.wall(), lang());
      if (item && deps.on(item.source)) deps.take(item);
    }) ?? (() => {}),
  ];
  return () => {
    for (const off of offs) off();
  };
}
