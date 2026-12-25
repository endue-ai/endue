/**
 * The policies' words in the desk's language (ADR 0250). `say(key, params)` reads one in the language
 * in force when it is asked for: a command's name, a question or a notice follows a change of it.
 */
import type { MessageParams } from "@endue-ai/bridge";
import { moduleText, type Speaks, wordsOf } from "../i18n/messages";
import * as catalogs from "./catalogs";

export const policyText = moduleText("policies", catalogs);
/** A word of the policies: its English id without the prefix. */
export type PolicyKey = Parameters<typeof policyText>[1];
export type PolicyWords = (key: PolicyKey, params?: MessageParams) => string;

/** The words of a desk that says its `language`; one that has none yet speaks English. */
export const policyWords = (desk: Speaks = {}): PolicyWords => wordsOf(policyText, desk);
