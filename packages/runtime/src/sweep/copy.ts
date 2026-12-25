/** Sweep's words in the desk's languages: its bar, its commands and what the next line carries. */
import { moduleText } from "../i18n/messages";
import * as catalogs from "./catalogs";

export const sweepText = moduleText("sweep", catalogs);
/** A word of Sweep's: its English id without the prefix. */
export type SweepKey = Parameters<typeof sweepText>[1];
