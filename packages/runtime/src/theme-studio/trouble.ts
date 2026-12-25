/**
 * What the two studios say of a thing that did not go through (ADR 0932): what did not happen in the
 * studio's words, and why in the kit's. A file with something wrong in it is said to be so, not "what
 * you wrote"; what the person stopped themselves says nothing.
 */
import type { ThemeMarketListResult } from "@endue-ai/bridge";
import { caught, failureKind } from "@endue-ai/ui";
import { type ErrorPanel, failureLine, reported } from "../failure";
import { hostOf } from "../settings-ui/market-words";

/** `error` under `title`; `wrong` is what a file that is not one of ours has wrong. */
export function trouble(title: string, error: unknown, wrong?: string): ErrorPanel | null {
  const kind = failureKind(error);
  if (kind === "cancelled") return null;
  const unfit = kind === "invalid" || error instanceof SyntaxError;
  return wrong !== undefined && unfit ? { title, error, cause: wrong } : caught(error, title);
}

/** What a market sent that is not what it lists, as the core refuses it. */
export const unlisted = (message: string) =>
  Object.assign(new Error(message), { code: "invalid_params" });

/** The markets that could not be read, a line each: what is listed may not be all there is. */
export function unreadMarkets(
  problems: ThemeMarketListResult["problems"],
  title: (market: string) => string,
): HTMLElement[] {
  return problems.map(({ market, message }) =>
    failureLine({ ...reported(message, title(hostOf(market))), tone: "warning" }),
  );
}
