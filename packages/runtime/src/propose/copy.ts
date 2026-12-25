/**
 * The words of what Eris proposes, in the desk's language (ADR 0250). What goes to the brain stays in
 * English, and so do the errors a command throws at its caller.
 */
import type { MessageParams } from "@endue-ai/bridge";
import { moduleText, type Speaks, wordsOf } from "../i18n/messages";
import * as catalogs from "./catalogs";

const text = moduleText("propose", catalogs);
/** A word of the proposals: its English id without the prefix. */
export type ProposeKey = Parameters<typeof text>[1];
export type ProposeWords = (key: ProposeKey, params?: MessageParams) => string;

/** The words of a desk that says its `language`; one that has none yet speaks English. */
export const proposeWords = (desk: Speaks = {}): ProposeWords => wordsOf(text, desk);
