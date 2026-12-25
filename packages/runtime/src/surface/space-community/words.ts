import { moduleText } from "../../i18n/messages";
import * as catalogs from "./catalogs";
export const communityText = moduleText("community", catalogs);
export type Words = (
  key: Parameters<typeof communityText>[1],
  vars?: Record<string, string | number>,
) => string;
