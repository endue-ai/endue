import { moduleText } from "../../i18n/messages";
import en from "./en.json";
import ko from "./ko.json";
export const communityText = moduleText("community", { en, ko });
export type Words = (
  key: Parameters<typeof communityText>[1],
  vars?: Record<string, string | number>,
) => string;
