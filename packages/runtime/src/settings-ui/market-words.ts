// The Market panel's words (ADR 0107): its copy in the Settings catalogs, a permission in words a
// person reads before allowing it, and the host an entry that is not verified comes from.
import type { Permission } from "@endue-ai/bridge";
import { permissionWords } from "../describe/words";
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
      const words = permissionWords(permission);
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
