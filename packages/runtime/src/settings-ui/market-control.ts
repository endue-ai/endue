/**
 * What Settings › Market and Settings › Apps share for an entry the market lists (ADR 0107,
 * ADR 0930): one question open at a time, before an install or update (with the bundle the person
 * reviewed, ADR 0863), a remove or going back (ADR 0912); the work queued one entry after another,
 * its row saying it works and, when it fails, what did not go through; and an installed market app's
 * Updates choice (ADR 0914). A theme or a design system's row puts it in force and gives the desk
 * back to the endue look before it goes, when the panel can (`look`).
 */
import type { BridgeClient, MarketListing } from "@endue-ai/bridge";
import type { ErrorPanel } from "../failure";
import type { SettingsLanguage } from "./copy";
import { marketActions } from "./market-actions";
import { type AskMode, marketAsk } from "./market-ask";
import type { Look } from "./market-looks";
import { type EntryParts, statusText } from "./market-row";
import { updatesPart } from "./market-updates";
import { notBack, notInstalled } from "./market-words";

const SCOPE = { permission: "app:manage" } as const;
const LOOK_SCOPE = { permission: "theme:manage" } as const;

/** A desk.market.install waiting on the install question (ADR 0863). */
export interface Waiting {
  resolve(result: { id: string; installed: boolean }): void;
  reject(error: unknown): void;
}

export interface ControlDeps {
  bridge: Pick<BridgeClient, "call">;
  language: SettingsLanguage;
  /** Where the question is drawn, for the focus to land on its Cancel. */
  root: HTMLElement;
  draw(): void;
  /** Reads the listings again once a piece of work ends. */
  load(): Promise<void>;
  /** The look a theme or design system row puts in force; none where the panel cannot. */
  look?(listing: MarketListing): Look | undefined;
  inUse?(listing: MarketListing): boolean;
  run?(id: string, args?: unknown): Promise<unknown>;
  /** The review waiting on the install question: taken when it runs, dropped when another opens. */
  review?: { take(): Waiting | undefined; drop(): void };
}

export interface MarketControl {
  /** The entry whose question is open now, and what for. */
  asking(): { id: string; mode: AskMode; sha256: string } | undefined;
  /** Opens the question on what is drawn now, its Cancel focused (ADR 0839). */
  question(listing: MarketListing, mode: AskMode): void;
  /** What an entry's row or detail draws: its status, question, failure, buttons and Updates. */
  partsOf(listing: MarketListing): EntryParts;
  /** Whether work for entry `id` runs or waits, and how its last piece failed. */
  busy(id: string): boolean;
  trouble(id: string): ErrorPanel | undefined;
  /** Runs `work` for entry `id` after what is queued; its failure, as `trouble` says it, is the entry's. */
  queue(
    id: string,
    work: () => Promise<unknown>,
    trouble?: (error: unknown) => ErrorPanel,
  ): Promise<void>;
  /** Resolves once the queue is empty. */
  idle(): Promise<void>;
  /** Queues `ready` first: the first read of the listings. */
  after(ready: Promise<void>): void;
}

export function marketControl(deps: ControlDeps): MarketControl {
  const { bridge, language, root, draw, load } = deps;
  /** Entries an install, an update or a remove is working on (CT-14). */
  const busy = new Set<string>();
  /** What did not go through for an entry, by its id, until something else is asked of it. */
  const troubles = new Map<string, ErrorPanel>();
  let asking: { id: string; mode: AskMode; sha256: string } | undefined;
  let pending: Promise<void> = Promise.resolve();
  const inUse = (listing: MarketListing) => deps.inUse?.(listing) ?? false;
  const run = (id: string, args?: unknown) => deps.run?.(id, args) ?? Promise.resolve();

  const queue: MarketControl["queue"] = (id, work, trouble = (error) => ({ error })) => {
    busy.add(id);
    draw();
    pending = pending.then(async () => {
      troubles.delete(id);
      try {
        await work();
      } catch (error) {
        troubles.set(id, trouble(error));
      }
      busy.delete(id);
      await load();
    });
    return pending;
  };
  const install = (listing: MarketListing) => {
    if (asking?.id !== listing.entry.id || asking.mode !== "install") return;
    // The bundle the person reviewed, as it was when the question opened (ADR 0863).
    const { sha256 } = asking;
    const waiting = deps.review?.take();
    asking = undefined;
    const { id, name, permissions } = listing.entry;
    const accept = permissions ?? listing.added;
    const work = async () => {
      try {
        const { market } = listing;
        const asked = { id, market, accept, sha256, scope: SCOPE };
        const { app } = await bridge.call("app.install", asked);
        waiting?.resolve({ id: app.id, installed: true });
      } catch (error) {
        waiting?.reject(error);
        throw error;
      }
    };
    void queue(id, work, (error) => notInstalled(error, name, language));
  };
  const remove = (listing: MarketListing) => {
    asking = undefined;
    const id = listing.entry.id;
    const look = deps.look?.(listing);
    const using = inUse(listing);
    void queue(id, async () => {
      // The endue look takes over before the one in force goes.
      if (look && using) await run(look.reset);
      // An official look is an app of the desk's release (ADR 0935); a theme market's is the theme
      // pipeline's.
      if (!look || listing.signer === "release")
        return bridge.call("app.remove", { app: id, scope: SCOPE });
      return bridge.call("theme.remove", { theme: id, scope: LOOK_SCOPE });
    });
  };
  /** Back to the version an update replaced (ADR 0912). */
  const goBack = ({ entry }: MarketListing) => {
    asking = undefined;
    const work = () => bridge.call("app.go_back", { app: entry.id, scope: SCOPE });
    void queue(entry.id, work, (error) => notBack(error, language));
  };
  const question = (listing: MarketListing, mode: AskMode) => {
    asking = { id: listing.entry.id, mode, sha256: listing.entry.sha256 };
    draw();
    const asked = root.querySelector<HTMLElement>(".market-ask");
    asked?.scrollIntoView?.({ block: "nearest" });
    asked?.querySelector<HTMLButtonElement>("button:last-child")?.focus();
  };
  const askFor = (listing: MarketListing, mode: AskMode) => {
    deps.review?.drop();
    question(listing, mode);
  };
  const actions = (listing: MarketListing) =>
    marketActions(listing, {
      language,
      asking: ({ entry }) => asking?.id === entry.id,
      busy: ({ entry }) => busy.has(entry.id),
      askFor,
      look: (listing) => deps.look?.(listing) !== undefined,
      inUse,
      use: (listing) => {
        const look = deps.look?.(listing);
        if (look) void queue(listing.entry.id, () => run(look.use, { id: listing.entry.id }));
      },
    });
  const partsOf = (listing: MarketListing): EntryParts => {
    const { entry } = listing;
    const ask =
      asking?.id === entry.id
        ? marketAsk(listing, asking.mode, language, {
            yes: () => ({ install, remove, back: goBack })[asking?.mode ?? "install"](listing),
            cancel: () => {
              deps.review?.drop();
              asking = undefined;
              draw();
            },
          })
        : null;
    const updates = updatesPart(listing, language, (choice) => {
      void queue(entry.id, () =>
        bridge.call("app.set_updates", { app: entry.id, updates: choice, scope: SCOPE }),
      );
    });
    return {
      language,
      status: statusText(listing, inUse(listing), language),
      ask,
      trouble: troubles.get(entry.id),
      actions: actions(listing),
      updates,
    };
  };
  return {
    asking: () => asking,
    busy: (id) => busy.has(id),
    trouble: (id) => troubles.get(id),
    question,
    partsOf,
    queue,
    idle: () => pending,
    after: (ready) => {
      pending = ready;
    },
  };
}
