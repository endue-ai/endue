/** The names of the local agents' commands, from the system module's catalogs (ADR 0250). */
import type { Language } from "@endue-ai/bridge";
import { type KeyOf, moduleText } from "../i18n/messages";
import * as catalogs from "./catalogs";

const text = moduleText("system", catalogs);

type Id = KeyOf<keyof typeof catalogs.en, "system">;
export type LocalCommandKey = KeyOf<Id, "localAgents">;

/** A command's name in `lang`, its app first: "Local agents: read a session". */
export const localCommandTitle = (lang: Language, key: LocalCommandKey): string =>
  text(lang, `localAgents.${key}` as Id);
