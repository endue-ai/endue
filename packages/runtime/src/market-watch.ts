/**
 * Noticing new versions of market apps (ADR 0913). The desk reads its markets by itself
 * (`market.list`: the signed indexes and their withdrawn lists, the theme markets, the desk's release
 * list) 30 s after start, then every four hours spread ± 10 % so desks do not arrive together, and
 * sooner after a failed read: the schedule of the desk's own updater (crates/desk-update/src/
 * schedule.rs). A read fetches each market's own files by their fixed URLs, so it never sends which
 * apps are installed. When market apps have a newer version, the desk says so quietly, once per new
 * version. The versions told are kept in the store. It does not count official apps, versions this
 * desk cannot run, unchecked code or a version gone back from. Safe mode and
 * desk.market.update-notices off tell nothing. The reads go on, because the withdrawn list protects
 * the desk. Each read first installs the updates that change nothing for the person (ADR 0914): what
 * it installed, and a pinned app's update, are not told. An installed app its market withdrew is
 * told whatever the setting (ADR 0915).
 */
import type { MarketListing, MarketWithdrawn, SettingContribution } from "@endue-ai/bridge";
import { ENTRIES, someText } from "./briefing/words";
import { moduleText } from "./i18n/messages";
import { tellWithdrawn } from "./market-withdrawn";
import type { NoticeInput } from "./notify";
import * as catalogs from "./policies/catalogs";
import type { DeskContext } from "./policies/context";

const text = moduleText("policies", catalogs);
const SCOPE = { permission: "app:manage" } as const;

/** The first read after start, the wait between reads, and the waits after failed reads in a row. */
export const WATCH_START = 30_000;
export const WATCH_EVERY = 4 * 60 * 60 * 1000;
export const WATCH_BACKOFF: readonly number[] = [60_000, 5 * 60_000, 30 * 60_000];
export const UPDATE_NOTICES = "desk.market.update-notices";
/** The store's record: the versions told, as `id@version`. */
export const TOLD_KEY = "market.updates.told";

export const MARKET_WATCH_SETTINGS: Record<string, SettingContribution> = {
  [UPDATE_NOTICES]: {
    kind: "boolean",
    default: true,
    description:
      "Say quietly when market apps have a newer version, once per version (ADR 0913). The desk reads the markets every four hours either way: their withdrawn lists turn off what must not run. A read never sends which apps are installed.",
  },
};

/** The wait after a read, `failures` the failed reads in a row; `jitter` in -1..=1 spreads it. */
export function nextWait(failures: number, jitter: number): number {
  const backoff = failures > 0 ? WATCH_BACKOFF[failures - 1] : undefined;
  if (backoff !== undefined) return backoff;
  return WATCH_EVERY * (1 + Math.max(-1, Math.min(1, jitter)) * 0.1);
}

/**
 * The listings worth telling: a market's app with a newer version this desk could install now, not
 * pinned (ADR 0914) and not among the apps just `updated` by themselves.
 */
export function updatesOf(
  listings: readonly MarketListing[],
  updated: ReadonlySet<string> = new Set(),
): MarketListing[] {
  return listings.filter(
    (l) =>
      l.entry.kind === "app" &&
      l.state === "update" &&
      l.signer !== "release" &&
      l.needs === undefined &&
      l.verified &&
      l.updates !== "pinned" &&
      !updated.has(l.entry.id),
  );
}

export interface WatchDeps {
  notify(input: NoticeInput): void;
  /** This start runs in safe mode: the markets are read, nothing is said. */
  safe?: boolean;
  /** A spread in -1..=1 for each wait; a test gives its own. */
  jitter?: () => number;
  /** The automatic updates (ADR 0914): what each read installs by itself is not told. */
  auto?: { update(listings: readonly MarketListing[]): Promise<Set<string>> };
}

export function installMarketWatch(
  ctx: Pick<DeskContext, "hub" | "bridge" | "clock" | "language">,
  deps: WatchDeps,
): () => void {
  const { bridge, clock } = ctx;
  const jitter = deps.jitter ?? (() => Math.random() * 2 - 1);
  let failures = 0;
  let stopped = false;
  let cancel: (() => void) | undefined;
  /** The versions told: read from the store once, and kept in this start when the store fails. */
  let told: string[] | undefined;

  const readTold = async (): Promise<string[]> => {
    if (told) return told;
    let value: unknown;
    try {
      ({ value } = await bridge.call("store.get", { key: TOLD_KEY }));
    } catch {}
    told ??= Array.isArray(value) ? value.filter((v) => typeof v === "string") : [];
    return told;
  };

  const tell = async (listings: readonly MarketListing[], updated: ReadonlySet<string>) => {
    if (deps.safe || ctx.hub.settings.get<unknown>(UPDATE_NOTICES, true) === false) return;
    const updates = updatesOf(listings, updated);
    const now = updates.map(({ entry }) => `${entry.id}@${entry.version}`);
    const before = await readTold();
    if (stopped) return;
    // A version told stays told while its app is not listed (its market did not answer).
    const listed = new Set(listings.map(({ entry }) => entry.id));
    const kept = before.filter((v) => !listed.has(v.slice(0, v.lastIndexOf("@"))));
    const next = [...now, ...kept.filter((v) => !now.includes(v))];
    if (now.some((v) => !before.includes(v))) {
      const lang = ctx.language?.() ?? "en";
      const names = updates.map(({ entry }) => entry.name || entry.id);
      deps.notify({
        caller: "desk",
        level: "info",
        title: text(lang, "marketUpdatesTitle", { names: someText(lang, names, ENTRIES) }),
        body: text(lang, "marketUpdatesBody"),
        actions: [{ label: text(lang, "marketUpdatesShow"), command: "desk.market.open" }],
      });
    }
    if (next.join("\n") === before.join("\n")) return;
    told = next;
    await bridge.call("store.set", { key: TOLD_KEY, value: next }).catch(() => {});
  };

  const withdrawnTold = tellWithdrawn(ctx, deps.notify);

  const read = async () => {
    cancel = undefined;
    let listings: MarketListing[] | undefined;
    let withdrawn: MarketWithdrawn[] = [];
    try {
      const listed = await bridge.call("market.list", { scope: SCOPE });
      ({ entries: listings, withdrawn = [] } = listed);
      failures = 0;
    } catch {
      failures += 1;
    }
    if (stopped) return;
    cancel = clock.after(nextWait(failures, jitter()), () => void read());
    if (!listings) return;
    // The app is off either way: told with notices off and in safe mode too (ADR 0915).
    await withdrawnTold(withdrawn).catch(() => {});
    if (stopped) return;
    const updated = (await deps.auto?.update(listings).catch(() => undefined)) ?? new Set<string>();
    if (stopped) return;
    await tell(listings, updated).catch(() => {});
  };

  cancel = clock.after(WATCH_START, () => void read());
  return () => {
    stopped = true;
    cancel?.();
  };
}
