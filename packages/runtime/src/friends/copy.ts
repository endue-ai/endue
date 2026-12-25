/** What Eris says of friends and appointments with them, from its catalogs (messages/, ADR 0250). */
import type { Language, MessageParams } from "@endue-ai/bridge";
import { type KeyOf, moduleText } from "../i18n/messages";
import * as catalogs from "./catalogs";

export type FriendsCopy = KeyOf<keyof typeof catalogs.en, "friends">;

const text = moduleText("friends", catalogs);

export const friendsText = (lang: Language, key: FriendsCopy, params?: MessageParams): string =>
  text(lang, key, params);
