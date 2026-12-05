// The Market panel's words (ADR 0107): its copy in the Settings catalogs, a permission in words a
// person reads before allowing it, and the host an entry that is not verified comes from.
import type { Permission } from "@endue-ai/bridge";
import { permissionWords } from "../describe/words";
import { type KeyOf, moduleText } from "../i18n/messages";
import type { SettingsLanguage } from "./copy";
import en from "./messages/en.json";
import ko from "./messages/ko.json";

const text = moduleText("settingsUi", { en, ko });
type Id = KeyOf<keyof typeof en, "settingsUi">;
export type Copy = KeyOf<Id, "market">;
export const say = (language: SettingsLanguage, key: Copy, vars?: Record<string, string>) =>
  text(language, `market.${key}` as Id, vars);

/** One permission in words a person reads before allowing it. */
export function permissionText(permission: Permission, language: SettingsLanguage): string {
  const p = permission as Permission & Record<string, unknown>;
  const list = (value: unknown) => (Array.isArray(value) ? value.join(", ") : "");
  switch (p.permission) {
    case "data:read":
      return list(p.kinds)
        ? say(language, "dataRead", { kinds: list(p.kinds) })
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
