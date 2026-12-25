/**
 * What Settings › Apps says of an installed app (ADR 0930), in the desk's language: where it came
 * from (app.list's `origin`), when and why its version came (`installed`), whether it is off for
 * this start or did not load, its row's line: where from, the version, and an update its market
 * offers, and, as the kit's panel says them, an app that did not load and a switch that failed.
 */
import type { AppInfo, AppInstalled, AppOrigin, MarketListing } from "@endue-ai/bridge";
import { type ErrorPanel, failureWords } from "../failure";
import { type KeyOf, moduleText } from "../i18n/messages";
import * as catalogs from "./catalogs";
import type { SettingsLanguage } from "./copy";

const text = moduleText("settingsUi", catalogs);
type Id = KeyOf<keyof typeof catalogs.en, "settingsUi">;
export type Words = KeyOf<Id, "installed">;
export const said = (language: SettingsLanguage, key: Words, vars?: Record<string, string>) =>
  text(language, `installed.${key}` as Id, vars);

/** An RFC 3339 time as a date in the desk's language: "1 January 2027", "2027년 1월 1일". */
export const dateText = (at: string, language: SettingsLanguage) =>
  new Date(at).toLocaleDateString(language, { year: "numeric", month: "long", day: "numeric" });

/** Where an app came from; a desk older than ADR 0930 says none, and its app reads as a folder's. */
export const originOf = (app: AppInfo): AppOrigin => app.origin ?? "developer";

export const originText = (app: AppInfo, language: SettingsLanguage) =>
  said(language, `origin.${originOf(app)}` as Words);

/** When and why its version came, as a sentence; none when the desk did not keep it. */
export function whyText(installed: AppInstalled | undefined, language: SettingsLanguage) {
  if (!installed) return null;
  const date = dateText(installed.at, language);
  return installed.why
    ? said(language, `why.${installed.why}` as Words, { date })
    : said(language, "saved", { date });
}

const HOLDS = { init: "hold.init", "safe-mode": "hold.safeMode", quarantine: "hold.quarantine" };

/** Why it is not running as chosen: it did not load, or something holds it off for this start. */
export function holdText(app: AppInfo, language: SettingsLanguage): string | null {
  if (app.status === "failed") return said(language, "failed");
  if (!app.enabled && app.heldOff) return said(language, HOLDS[app.heldOff] as Words);
  return null;
}

/** An app that did not load: what is wrong in its app.json, in the core's words, is in Details. */
export function notLoaded(app: AppInfo, language: SettingsLanguage): ErrorPanel | undefined {
  if (app.status !== "failed") return undefined;
  const title = said(language, "failed");
  if (!app.error) return { title };
  const [cause, fix] = [said(language, "failedCause"), said(language, "failedFix")];
  return { title, error: app.error, cause, fix };
}

/**
 * A switch that did not go through. The desk may always turn an app on, so a refusal is about the
 * version: its market withdrew it (ADR 0836). What cannot be turned off is a library, a theme or a
 * design system, which others use at any time.
 */
export function notTurned(
  error: unknown,
  { name, on }: { name: string; on: boolean },
  language: SettingsLanguage,
): ErrorPanel {
  const title = said(language, on ? "onFailed" : "offFailed", { name });
  const { kind } = failureWords(error, language);
  if (on && kind === "denied") {
    const [cause, fix] = [said(language, "withdrawn"), said(language, "withdrawnFix")];
    return { title, error, cause, fix };
  }
  if (!on && kind === "unsupported") return { title, error, cause: said(language, "staysOn") };
  return { title, error };
}

/** The row's line: where from, the version, an update its market offers, and why it is not on. */
export function lineText(
  app: AppInfo,
  listing: MarketListing | undefined,
  language: SettingsLanguage,
): string {
  const version = app.manifest?.version;
  const update =
    listing?.state === "update"
      ? said(language, "update", { version: listing.entry.version })
      : undefined;
  const off = holdText(app, language) ?? (app.enabled ? undefined : said(language, "off"));
  return [originText(app, language), version, update, off].filter(Boolean).join(" · ");
}
