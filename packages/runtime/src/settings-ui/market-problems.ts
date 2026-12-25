/**
 * What the markets reported, at the top of Settings › Market (ADR 0915): market.list's problems,
 * each market's host and what it said, in the core's words. A market that cannot be read, a list
 * dated ahead of this computer's clock (with both times and what to check), a withdrawn list that
 * cannot be read, or a version its market withdrew. A status on a warning surface, drawn only when
 * there is something to say.
 */
import type { MarketProblem } from "@endue-ai/bridge";
import { h } from "../shell/dom";
import type { SettingsLanguage } from "./copy";
import { say } from "./market-words";

/** A market's host, or the name as it is when it is not a URL. */
function hostOf(market: string): string {
  try {
    return new URL(market).host || market;
  } catch {
    return market;
  }
}

export function problemsPart(
  problems: readonly MarketProblem[],
  language: SettingsLanguage,
): HTMLElement | null {
  if (problems.length === 0) return null;
  return h(
    "div",
    { class: "market-problems", role: "status" },
    h("p", { class: "market-problems-title" }, say(language, "problems")),
    h(
      "ul",
      {},
      problems.map(({ market, message }) => h("li", {}, `${hostOf(market)}: ${message}`)),
    ),
  );
}
