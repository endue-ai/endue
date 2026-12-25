// The official apps a desk can download, as its build carries them (scripts/official-catalog.mjs).
import type { Language } from "@endue-ai/bridge";
import catalog from "./catalog.generated.json";

/** A command an official app would give Eris once installed. */
export interface OfficialCommand {
  readonly id: string;
  /** In English and in every other language the app's catalog speaks. */
  readonly titles: { readonly en: string } & Readonly<Partial<Record<Language, string>>>;
  readonly keywords: readonly string[];
  readonly description: string;
}

/** An official app that is not installed: what the desk can say of it without the network. */
export interface OfficialApp {
  readonly id: string;
  /** Group ids from the release list, such as `dev-tools`; a group's name is its reader's text. */
  readonly groups: readonly string[];
  readonly icon: string | null;
  /** The name its window carries in each of the desk's languages. */
  readonly names: Readonly<Record<Language, string>>;
  readonly commands: readonly OfficialCommand[];
}

/** Every official app, in the release list's order. */
export const officialApps: readonly OfficialApp[] = catalog.apps;
