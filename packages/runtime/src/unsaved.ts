/**
 * A record of the desk's own that the core did not save. The desk's parts write theirs and let a
 * failure go (`.catch(() => {})`), for a part goes on with what it holds: the person learnt of
 * nothing, and after a restart the desk was back at the last save. The core's client hears every
 * call of the runtime's own that was refused (`BridgeClient.onRefused`), so one place tells of all of
 * them, however the write was made:
 *
 * - a record the store did not take (one grown past its limit): a notice for that record, once in a
 *   run, with the core's own words, which say how large it is and how large it may be;
 * - a file that could not be written (a full disk): one notice for all the records, once in a run,
 *   with why in the person's words (docs/design/errors.md), and it stays until it is dismissed;
 * - for each record, once in a run, a line in the log with the whole error.
 *
 * An app's own write is that app's to tell of, and a page whose host keeps no store loses nothing.
 */
import type { BridgeCallError, BridgeClient, Language } from "@endue-ai/bridge";
import { failureWords, ownText } from "@endue-ai/ui";
import type { Notify } from "./gesture";
import type { NoticeInput } from "./notify";
import { type PolicyWords, policyWords } from "./policies/words";

/** What it needs of the desk: the core's client, and the language in force. */
export interface UnsavedDesk {
  bridge: Pick<BridgeClient, "onRefused">;
  language?: (() => Language) | undefined;
}

/** Whether the file itself could not be written: every record's trouble, not this one's. */
const ofTheFile = (error: BridgeCallError) => error.code === "io_error";

/** The notice of a record that was not saved, or of all of them where the file was not written. */
export function unsavedNotice(
  key: string,
  error: BridgeCallError,
  say: PolicyWords = policyWords(),
  language: Language = "en",
): NoticeInput {
  const file = ofTheFile(error);
  const why = file
    ? failureWords(error, language).cause
    : say("unsavedSaid", { said: ownText(error) });
  return {
    caller: "desk",
    title: file ? say("unsavedStore") : say("unsavedRecord", { key }),
    body: say("unsavedBody", { why }),
    level: file ? "error" : "warning",
  };
}

/** Tell the person of the desk's own records that are not saved. Returns what stops it. */
export function installUnsaved(desk: UnsavedDesk, deps: { notify: Notify }): () => void {
  const say = policyWords(desk);
  /** The records logged in this run: a part that saves every second fills no log on a full disk. */
  const logged = new Set<string>();
  /** What was told in this run: a record's key, or "" for the file all of them are kept in. */
  const told = new Set<string>();
  return desk.bridge.onRefused((error, request) => {
    if (request.method !== "store.set" || error.code === "unsupported") return;
    const { key } = request.params;
    if (!logged.has(key)) console.error(`desk: the record ${key} was not saved:`, error);
    logged.add(key);
    const about = ofTheFile(error) ? "" : key;
    if (told.has(about)) return;
    told.add(about);
    deps.notify(unsavedNotice(key, error, say, desk.language?.() ?? "en"));
  });
}
