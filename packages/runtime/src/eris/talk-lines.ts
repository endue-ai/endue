/**
 * Her fixed lines in a spoken turn (`talk.ts`), in every language, from Eris's catalogs
 * (`eris.talk.*`).
 */
import { LANGUAGES, type Language } from "@endue-ai/bridge";
import { erisText } from "./copy";

const lines = (key: "nothing" | "refused" | "unheard" | "speechRefused" | "failed") =>
  Object.fromEntries(LANGUAGES.map((lang) => [lang, erisText(lang, `talk.${key}`)])) as Record<
    Language,
    string
  >;

/** What she says when she heard a voice and no words; short enough for one line of soul text. */
export const NOTHING_LINES = lines("nothing");
/** What she says when the person did not allow the microphone, or there is none. */
export const REFUSED_LINES = lines("refused");
/** What she says, once a session, when this computer cannot turn speech into words. */
export const UNHEARD_LINES = lines("unheard");
/** What she says when the OS refused speech recognition: where to turn it on, or type. */
export const SPEECH_REFUSED_LINES = lines("speechRefused");
/** What she says when the answer itself could not be had (the bridge failed). */
export const FAILED_LINES = lines("failed");
