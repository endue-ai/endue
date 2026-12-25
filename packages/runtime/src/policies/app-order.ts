/**
 * The order in which Eris reaches for a way to do what the person asks (ADR 0907), written once:
 * the descriptions of `desk.eris.app.make` (`eris-make/specs.ts`), `desk.market.search` and
 * `desk.market.install` (`app-tools.ts`) each end with it, so every brain reads the same order on
 * each of them. The core holds the deterministic half: the person's words that ask her to make an
 * app or to look in the market offer no official app (`crates/desk-core/src/official_tools/order.rs`).
 */
export const ORDER =
  "Order: an installed app's command first, then the official app desk.market.install offers, then desk.market.search, then desk.eris.app.make. The person's own words come first: when they ask you to make an app, make it; when they ask you to look in the market, search it.";
