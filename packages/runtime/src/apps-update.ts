/**
 * Updating installed apps, shared by Eris's `desk.apps.update` (ADR 0929) and Settings › Apps'
 * Update all (ADR 0933). The plan sorts the listings that offer an update: an update of all leaves
 * out what the person pinned (ADR 0914), and naming the app updates it as by hand; one whose market
 * is not verified is left out; one that asks for new permissions waits for the person's review; the
 * rest ask for nothing new and go at once. An install takes the bundle and the permissions that were
 * shown (the listing's own, or the review's), so the core refuses one that changed (ADR 0863).
 */
import type { BridgeClient, MarketListing, Permission } from "@endue-ai/bridge";

export const UPDATE_SCOPE = { permission: "app:manage" } as const;

export interface UpdatePlan {
  /** Updates that ask for nothing new and come verified: they go at once. */
  quiet: MarketListing[];
  /** Updates that ask for new permissions: the person reviews them first. */
  asking: MarketListing[];
  /** Updates whose market is not verified: left out. */
  unverified: MarketListing[];
  /** Apps the person pinned, left out of an update of all. */
  pinned: MarketListing[];
}

/** The listings that offer an update, only `wanted` when it is named, sorted by how each may go. */
export function planUpdates(entries: readonly MarketListing[], wanted?: string): UpdatePlan {
  const plan: UpdatePlan = { quiet: [], asking: [], unverified: [], pinned: [] };
  for (const listing of entries) {
    if (listing.state !== "update") continue;
    if (wanted !== undefined && listing.entry.id !== wanted) continue;
    if (wanted === undefined && listing.updates === "pinned") plan.pinned.push(listing);
    else if (!listing.verified) plan.unverified.push(listing);
    else if ((listing.added ?? []).length > 0) plan.asking.push(listing);
    else plan.quiet.push(listing);
  }
  return plan;
}

/** What an update was shown with: the bundle (`app.install`'s pin) and what it accepts. */
export interface Shown {
  sha256: string;
  permissions: Permission[];
}

export const shownOf = ({ entry }: MarketListing): Shown => ({
  sha256: entry.sha256,
  permissions: entry.permissions ?? [],
});

/** The market's notes on the version, for an answer: only when the core gave some. */
export const notesOf = ({ entry }: MarketListing): { notes?: string } =>
  entry.notes ? { notes: entry.notes } : {};

/** Installs the update `listing` offers, pinned to what was shown (the listing's own by default). */
export function installUpdate(
  bridge: Pick<BridgeClient, "call">,
  listing: MarketListing,
  options: { shown?: Shown; why?: "eris" } = {},
) {
  const { sha256, permissions } = options.shown ?? shownOf(listing);
  return bridge.call("app.install", {
    id: listing.entry.id,
    market: listing.market,
    accept: permissions,
    sha256,
    ...(options.why ? { why: options.why } : {}),
    scope: UPDATE_SCOPE,
  });
}
