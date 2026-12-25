// The Market panel's words (ADR 0107): its copy in the Settings catalogs, a permission in words a
// person reads before allowing it, the host an entry comes from, a bundle's size, a group's name, and
// an install that failed.
import type { Permission } from "@endue-ai/bridge";
import { failureNotice, worded } from "@endue-ai/ui";
import { permissionWords } from "../describe/words";
import { type ErrorPanel, failureWords } from "../failure";
import { type KeyOf, moduleText } from "../i18n/messages";
import * as catalogs from "./catalogs";
import type { SettingsLanguage } from "./copy";

const text = moduleText("settingsUi", catalogs);
type Id = KeyOf<keyof typeof catalogs.en, "settingsUi">;
export type Copy = KeyOf<Id, "market">;
export const say = (language: SettingsLanguage, key: Copy, vars?: Record<string, string>) =>
  text(language, `market.${key}` as Id, vars);

/** A kind of item in words; its id when the catalogs do not name it. */
function kindText(language: SettingsLanguage, kind: string): string {
  const key = `connections.kind.${kind}`;
  return `settingsUi.${key}` in catalogs.en ? text(language, key as Id) : kind;
}

/** One permission in words a person reads before allowing it. */
export function permissionText(permission: Permission, language: SettingsLanguage): string {
  const p = permission as Permission & Record<string, unknown>;
  const comma = text(language, "connections.comma");
  const list = (value: unknown) => (Array.isArray(value) ? value.join(comma) : "");
  switch (p.permission) {
    case "data:read":
      return Array.isArray(p.kinds) && p.kinds.length
        ? say(language, "dataRead", { kinds: list(p.kinds.map((k) => kindText(language, k))) })
        : say(language, "dataReadAll");
    case "net:fetch":
      return say(language, "netFetch", { hosts: list(p.hosts) });
    case "fs:read":
      return say(language, "fsRead", { paths: list(p.paths) });
    case "fs:write":
      return say(language, "fsWrite", { paths: list(p.paths) });
    default: {
      const words = permissionWords(permission, language);
      return say(language, "otherPermission", {
        words: words.charAt(0).toUpperCase() + words.slice(1),
      });
    }
  }
}

export const hostOf = (url: string) => {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
};

/** A bundle's size in MB with one decimal, 1 MB being 1,000,000 bytes, in the desk's number format. */
export const sizeText = (bytes: number, language: SettingsLanguage) =>
  say(language, "size", {
    size: new Intl.NumberFormat(language, {
      minimumFractionDigits: 1,
      maximumFractionDigits: 1,
    }).format(bytes / 1_000_000),
  });

/**
 * An install that failed, as the kit's panel says it. A refusal is about what a market sent, never
 * about what the person wrote or a permission of an app, so those kinds have words of their own;
 * what could not be read or written is the download.
 */
export function notInstalled(
  error: unknown,
  name: string,
  language: SettingsLanguage,
  title = say(language, "notInstalled", { name }),
): ErrorPanel {
  const { kind } = failureWords(error, language);
  if (kind === "invalid" || kind === "denied")
    return { title, error, cause: say(language, "refused"), fix: say(language, "reviewAgain") };
  if (kind === "exists")
    return { title, error, cause: say(language, "hasOther"), fix: say(language, "removeFirst") };
  if (kind !== "io") return { title, error };
  const { cause, fix } = failureWords({ code: "offline" }, language);
  return { title, error, cause, fix };
}

/** The version before an update that did not come back: withdrawn, changed or no longer kept. */
export function notBack(error: unknown, language: SettingsLanguage): ErrorPanel {
  const { kind } = failureWords(error, language);
  const gone = kind === "invalid" || kind === "denied" || kind === "notFound";
  return {
    title: say(language, "notBack"),
    error,
    ...(gone && { cause: say(language, "noEarlier") }),
  };
}

/** What one of these says under its title, in one text: for a notice, which has no Details. */
export function panelNotice(panel: ErrorPanel, language: SettingsLanguage): string {
  const { error, cause, fix } = panel;
  if (typeof cause !== "string") return failureNotice(error, language);
  return worded(cause, fix, language).message;
}

/** The group of the apps a desk had (#1848): outside the release groups' ids (`^[a-z]…`). */
export const HAD_GROUP = "_had";

/**
 * A bundle group of the release by its name in the catalogs, its id when they do not name it. A
 * message id takes no dash, so `dev-tools` reads `market.group.devTools`.
 */
export function groupText(language: SettingsLanguage, id: string): string {
  if (id === HAD_GROUP) return say(language, "hadGroup");
  const key = `market.group.${id.replace(/-([a-z0-9])/g, (_, c: string) => c.toUpperCase())}`;
  return `settingsUi.${key}` in catalogs.en ? text(language, key as Id) : id;
}
